/* ------------------------------------------------------------------ */
/*  Math Edge Orchestrator — Coverage, Score, Matrices, & Do Next      */
/* ------------------------------------------------------------------ */

import {
  type DecisionEdgeReport,
  type MathEdgeActionItem,
  type MathEdgeReport,
  type MathEdgeScore,
  type MathEdgeSourceKind,
  type MathEdgeTrade,
  type SourceCoverageReport,
} from "./types";
import {
  benjaminiHochberg,
  buildRDistribution,
  computeCoreStats,
  computeMarkovAndRuns,
  computeRiskAndMonteCarlo,
  computeRobustness,
  computeWinRateAnalysis,
  dayBlockBootstrap,
  mean,
  sampleStdDev,
  sampleVariance,
} from "./stats";
import { computeDecisionEdge } from "./decision-edge";
import {
  computeAnytimeValidBetting,
  computeHierarchicalSetupShrinkage,
  computePBO,
  computePortfolioPosteriorExpectancy,
  computeRiskConstrainedKellyAndCVaR,
  computeSharpeInference,
  computeUpgradedMathEdgeScore,
  detectChangepointBOCPD,
  stationaryBootstrap,
} from "./advanced";

export * from "./types";
export * from "./stats";
export * from "./decision-edge";
export * from "./advanced";

const EPS = 1e-8;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function sessionTimeBucket(hourNy: number | null): string {
  if (hourNy == null) return "Unknown";
  if (hourNy < 9) return "Pre-NY";
  if (hourNy < 11) return "NY Open";
  if (hourNy < 13) return "NY Mid";
  if (hourNy < 16) return "NY PM";
  return "After";
}

/** Audit coverage and detect selection bias between included (with R) and excluded (without R) trades. */
export function computeCoverageAndBias(trades: MathEdgeTrade[]): SourceCoverageReport {
  const included = trades.filter((t) => t.r != null && Number.isFinite(t.r));
  const excluded = trades.filter((t) => t.r == null || !Number.isFinite(t.r));

  const winRateOf = (arr: MathEdgeTrade[]) => {
    const decided = arr.filter((t) => Math.abs(t.netPnl) > 0.01);
    if (decided.length === 0) return null;
    return decided.filter((t) => t.netPnl > 0.01).length / decided.length;
  };
  const avgPnlOf = (arr: MathEdgeTrade[]) => (arr.length > 0 ? mean(arr.map((t) => t.netPnl)) : null);

  const incWR = winRateOf(included);
  const excWR = winRateOf(excluded);
  const incPnl = avgPnlOf(included);
  const excPnl = avgPnlOf(excluded);

  let flagged = false;
  let warning: string | null = null;
  if (included.length >= 3 && excluded.length >= 3) {
    const wrDiff = incWR != null && excWR != null ? Math.abs(incWR - excWR) : 0;
    const pnlBase = incPnl != null ? Math.max(10, Math.abs(incPnl)) : 10;
    const pnlDiffRatio = incPnl != null && excPnl != null ? Math.abs(incPnl - excPnl) / pnlBase : 0;
    if (wrDiff >= 0.08 || pnlDiffRatio >= 0.35) {
      flagged = true;
      const wrPart =
        incWR != null && excWR != null
          ? `win rate ${(incWR * 100).toFixed(0)}% vs ${(excWR * 100).toFixed(0)}%`
          : "";
      const pnlPart =
        incPnl != null && excPnl != null
          ? `avg P&L $${incPnl.toFixed(0)} vs $${excPnl.toFixed(0)}`
          : "";
      warning = `Excluded trades (${excluded.length}) differ from included trades (${[wrPart, pnlPart].filter(Boolean).join(", ")}). Results may be biased.`;
    }
  }

  return {
    totalTrades: trades.length,
    withR: included.length,
    excludedWithoutR: excluded.length,
    withPricePath: trades.filter((t) => t.pricePath.length > 0).length,
    withOriginalSlTp: trades.filter((t) => t.initialSl != null && t.initialTp != null).length,
    withMoveHistory: trades.filter((t) => t.actions.length > 0).length,
    withSetup: trades.filter((t) => t.setup != null).length,
    selectionBias: {
      flagged,
      includedCount: included.length,
      excludedCount: excluded.length,
      includedWinRate: incWR,
      excludedWinRate: excWR,
      includedAvgPnl: incPnl,
      excludedAvgPnl: excPnl,
      warning,
    },
  };
}

/** Setup × Time × Side cells with Bayesian hierarchical shrinkage & strict n >= 20 significance gate. */
function computeSetupTimeSideMatrix(
  usable: MathEdgeTrade[],
  globalMean: number | null,
  globalVar: number | null,
) {
  if (usable.length === 0 || globalMean == null) return { cells: [], trialSharpes: [] as number[] };
  const groups = new Map<string, { setup: string; timeBucket: string; side: "long" | "short"; rs: number[] }>();

  for (const t of usable) {
    if (!t.setup) continue;
    const tb = sessionTimeBucket(t.entryHourNy);
    const key = `${t.setup}|${tb}|${t.direction}`;
    const g = groups.get(key) ?? { setup: t.setup, timeBucket: tb, side: t.direction, rs: [] };
    g.rs.push(t.r!);
    groups.set(key, g);
  }

  const groupArr = Array.from(groups.values());
  const trialSharpes: number[] = [];
  for (const g of groupArr) {
    if (g.rs.length >= 5) {
      const m = mean(g.rs);
      const sd = sampleStdDev(g.rs);
      if (m != null && sd != null && sd > EPS) {
        // Scale sub-slice Sharpe variance to full-sample length n per Bailey & López de Prado (2014)
        trialSharpes.push((m / sd) * Math.sqrt(g.rs.length / usable.length));
      }
    }
  }

  const cells = computeHierarchicalSetupShrinkage(groupArr, globalMean, globalVar, benjaminiHochberg);
  return { cells, trialSharpes };
}

/**
 * Build a T × N performance matrix across candidate "best rules" for CSCV PBO.
 * Uses resolved decision-rule variants when available, falling back to distinct setup rules.
 */
function buildRulePboMatrix(usable: MathEdgeTrade[], decisionEdge: DecisionEdgeReport): number[][] {
  // 1. Prefer resolved decision rule variants (SL tighten, BE, profit lock, TP move, partial, add)
  const resolvedByTrade = decisionEdge.timelines
    .map((tl) => {
      const byType = new Map<string, number>();
      for (const a of tl.actions) {
        if (a.status === "resolved" && a.valueR != null) {
          byType.set(a.type, (byType.get(a.type) ?? 0) + a.valueR);
        }
      }
      return byType;
    })
    .filter((m) => m.size > 0);

  const ruleTypes = [
    "sl_tightened_below_be",
    "sl_breakeven",
    "sl_locked_profit",
    "partial",
    "tp_change",
  ].filter((t) => resolvedByTrade.filter((m) => m.has(t)).length >= 4);

  if (resolvedByTrade.length >= 12 && ruleTypes.length >= 2) {
    return resolvedByTrade.map((m) => ruleTypes.map((t) => m.get(t) ?? 0));
  }

  // 2. Fallback: evaluate candidate setup rules across chronological trade windows
  const setupCounts = new Map<string, number>();
  for (const t of usable) {
    if (t.setup) setupCounts.set(t.setup, (setupCounts.get(t.setup) ?? 0) + 1);
  }
  const activeSetups = Array.from(setupCounts.entries())
    .filter(([, cnt]) => cnt >= 5)
    .map(([s]) => s);

  if (usable.length >= 16 && activeSetups.length >= 2) {
    // Group into chronological periods of ~2 trades so each row is a time slice
    const rows: number[][] = [];
    for (let i = 0; i < usable.length; i++) {
      const t = usable[i];
      rows.push(activeSetups.map((s) => (t.setup === s ? t.r! : 0)));
    }
    return rows;
  }

  return [];
}

/**
 * Legacy Math Edge Score (0–100) preserved for Old vs. New comparison and existing tests.
 */
export function computeMathEdgeScore(params: {
  n: number;
  expectancy: number | null;
  probAboveZero: number | null;
  sqn: number | null;
  riskOfRuin: number | null;
  first70Expectancy: number | null;
  last30Expectancy: number | null;
  withoutTop5Expectancy: number | null;
}): MathEdgeScore {
  const { n, expectancy, probAboveZero, sqn, riskOfRuin, first70Expectancy, last30Expectancy, withoutTop5Expectancy } =
    params;

  if (n < 30 || expectancy == null) {
    const remaining = Math.max(0, 30 - n);
    return {
      status: "locked",
      score: null,
      cappedAt30: false,
      verdict: "Locked",
      unlockMessage: `${remaining} more trades with initial SL`,
      components: {
        probPositive: { points: 0, max: 30, raw: probAboveZero },
        sqn: { points: 0, max: 20, raw: sqn },
        survival: { points: 0, max: 20, raw: riskOfRuin != null ? 1 - riskOfRuin : null },
        recency: { points: 0, max: 15, raw: null },
        outlierResilience: { points: 0, max: 15, raw: null },
      },
    };
  }

  const pProb = probAboveZero != null ? clamp((probAboveZero - 0.5) / 0.5, 0, 1) * 30 : 0;
  const pSqn = sqn != null ? clamp(sqn / 3, 0, 1) * 20 : 0;
  const survivalRaw = riskOfRuin != null ? 1 - riskOfRuin : null;
  const pSurv = survivalRaw != null ? clamp(survivalRaw, 0, 1) * 20 : 0;

  let recencyRatio: number | null = null;
  let pRec = 0;
  if (first70Expectancy != null && last30Expectancy != null && first70Expectancy > EPS) {
    recencyRatio = last30Expectancy / first70Expectancy;
    pRec = clamp(recencyRatio, 0, 1) * 15;
  } else if (last30Expectancy != null && last30Expectancy > EPS && (first70Expectancy ?? 0) <= EPS) {
    recencyRatio = 1;
    pRec = 15;
  }

  let outlierRatio: number | null = null;
  let pOut = 0;
  if (withoutTop5Expectancy != null && expectancy > EPS) {
    outlierRatio = withoutTop5Expectancy / expectancy;
    pOut = clamp(outlierRatio, 0, 1) * 15;
  }

  const rawTotal = pProb + pSqn + pSurv + pRec + pOut;
  const cappedAt30 = expectancy <= 0;
  const score = Math.round(cappedAt30 ? Math.min(30, rawTotal) : clamp(rawTotal, 0, 100));
  const status = n < 100 ? "provisional" : "ready";

  let verdict: string;
  if (expectancy <= 0) {
    verdict = "No edge yet";
  } else if (score >= 75) {
    verdict = status === "provisional" ? "Early signal" : "Edge is real";
  } else if (score >= 55) {
    verdict = "Developing edge";
  } else {
    verdict = "Unproven edge";
  }

  return {
    status,
    score,
    cappedAt30,
    verdict,
    unlockMessage: null,
    components: {
      probPositive: { points: Math.round(pProb * 10) / 10, max: 30, raw: probAboveZero },
      sqn: { points: Math.round(pSqn * 10) / 10, max: 20, raw: sqn },
      survival: { points: Math.round(pSurv * 10) / 10, max: 20, raw: survivalRaw },
      recency: { points: Math.round(pRec * 10) / 10, max: 15, raw: recencyRatio },
      outlierResilience: { points: Math.round(pOut * 10) / 10, max: 15, raw: outlierRatio },
    },
  };
}

/** Generate up to 3 concise, plain-English next actions grounded in user metrics. */
function buildDoNext(report: Omit<MathEdgeReport, "doNext">): MathEdgeActionItem[] {
  const candidates: Array<Omit<MathEdgeActionItem, "priority"> & { weight: number }> = [];

  const negativeDecisions = report.decisionEdge.byType
    .filter((d) => d.resolvedCount > 0 && d.netEffectR != null && d.netEffectR < -0.1)
    .sort((a, b) => a.netEffectR! - b.netEffectR!);
  if (negativeDecisions.length > 0) {
    const worst = negativeDecisions[0];
    candidates.push({
      id: `stop_${worst.type}`,
      title: `Stop ${worst.shortLabel.toLowerCase()}`,
      evidence: `${worst.netEffectR!.toFixed(2)}R across ${worst.resolvedCount} trades`,
      impactR: Math.abs(worst.netEffectR!),
      tone: "danger",
      weight: Math.abs(worst.netEffectR!) * 2 + 2,
    });
  }

  if (report.advanced.changepoint.edgeDecayDetected) {
    candidates.push({
      id: "edge_decay",
      title: "Review recent shift",
      evidence: `Recent ${report.advanced.changepoint.postMeanR?.toFixed(2) ?? "—"}R vs prior ${report.advanced.changepoint.preMeanR?.toFixed(2) ?? "—"}R`,
      impactR: null,
      tone: "danger",
      weight: 4.5,
    });
  }

  if (report.risk.riskOfRuin != null && report.risk.riskOfRuin > 0.1) {
    const safeDollars = report.advanced.constrainedKelly.safeRiskDollars;
    candidates.push({
      id: "lower_risk_per_trade",
      title: "Trim risk size",
      evidence: safeDollars != null ? `Cap risk near $${Math.round(safeDollars)} / trade` : `${(report.risk.riskOfRuin * 100).toFixed(1)}% breach risk`,
      impactR: null,
      tone: "danger",
      weight: 3.8,
    });
  }

  if (report.coverage.excludedWithoutR > 0) {
    candidates.push({
      id: "record_initial_sl",
      title: "Log initial stops",
      evidence: `${report.coverage.excludedWithoutR} of ${report.coverage.totalTrades} trades missing SL`,
      impactR: null,
      tone: "warning",
      weight: report.coverage.selectionBias.flagged ? 4 : 1.5,
    });
  }

  const positiveDecisions = report.decisionEdge.byType
    .filter((d) => d.resolvedCount >= 3 && d.netEffectR != null && d.netEffectR > 0.25)
    .sort((a, b) => b.netEffectR! - a.netEffectR!);
  if (positiveDecisions.length > 0) {
    const best = positiveDecisions[0];
    candidates.push({
      id: `keep_${best.type}`,
      title: `Keep ${best.shortLabel.toLowerCase()}`,
      evidence: `+${best.netEffectR!.toFixed(2)}R across ${best.resolvedCount} trades`,
      impactR: best.netEffectR!,
      tone: "positive",
      weight: best.netEffectR! + 1.2,
    });
  }

  const tradesNeeded = report.advanced.sharpeInference.tradesStillNeeded ?? (report.coreStats.n < 30 ? 30 - report.coreStats.n : null);
  if (tradesNeeded != null && tradesNeeded > 0) {
    candidates.push({
      id: "collect_sample",
      title: `Log ${tradesNeeded} more trades`,
      evidence: `${report.coreStats.n} of ${report.coverage.totalTrades} usable`,
      impactR: null,
      tone: "warning",
      weight: 1.0,
    });
  }

  return candidates
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map((c, idx) => ({
      id: c.id,
      priority: (idx + 1) as 1 | 2 | 3,
      title: c.title,
      evidence: c.evidence,
      impactR: c.impactR,
      tone: c.tone,
    }));
}

export interface MathEdgeOptions {
  source: MathEdgeSourceKind;
  sourceLabel: string;
  isSample?: boolean;
  /** Firm max drawdown in account currency (e.g. $2,000 on 50K eval). */
  firmMaxDrawdown?: number | null;
  /** Remaining drawdown room in dollars (defaults to firmMaxDrawdown if omitted). */
  remainingDrawdownRoomDollars?: number | null;
  firmTrailing?: boolean;
  firmRuleLabel?: string;
}

export function buildMathEdgeReport(
  rawTrades: MathEdgeTrade[],
  opts: MathEdgeOptions,
): MathEdgeReport {
  const chronological = rawTrades.slice().sort((a, b) => a.entryTimeMs - b.entryTimeMs);
  const coverage = computeCoverageAndBias(chronological);
  const usable = chronological.filter((t) => t.r != null && Number.isFinite(t.r));
  const rValues = usable.map((t) => t.r!);

  const decisionEdge = computeDecisionEdge(chronological);
  const coreStats = computeCoreStats(rValues);
  const bootstrap = dayBlockBootstrap(usable.map((t) => ({ date: t.date, r: t.r! })));
  const winRate = computeWinRateAnalysis(
    coreStats.wins,
    coreStats.losses,
    coreStats.avgWinR,
    coreStats.avgLossR,
  );
  const { markov, runsTest } = computeMarkovAndRuns(rValues);
  const { cells: setupTimeSide, trialSharpes } = computeSetupTimeSideMatrix(
    usable,
    coreStats.expectancy,
    sampleVariance(rValues),
  );

  // Convert firm max drawdown ($) into R using median initial risk money
  const riskMoneys = usable
    .map((t) => t.initialRiskMoney)
    .filter((m): m is number => m != null && m > EPS)
    .sort((a, b) => a - b);
  const typicalRiskMoney = riskMoneys.length > 0 ? riskMoneys[Math.floor(riskMoneys.length / 2)] : null;
  const firmDrawdownR =
    opts.firmMaxDrawdown != null && opts.firmMaxDrawdown > 0 && typicalRiskMoney != null
      ? opts.firmMaxDrawdown / typicalRiskMoney
      : null;

  // Stationary bootstrap (Politis & Romano)
  const statBoot = stationaryBootstrap(rValues);

  // Count EVERY setup slice and decision rule tried for DSR deflation
  const decisionRuleTrials =
    decisionEdge.byType.filter((d) => d.timesUsed > 0).length +
    decisionEdge.bestRules.length;
  const trialsCounted = Math.max(1, setupTimeSide.length + decisionRuleTrials);

  const sharpeInference = computeSharpeInference(rValues, {
    trialsCounted,
    trialSharpes,
  });

  // CSCV Probability of Backtest Overfitting for best-rule choices
  const pboMatrix = buildRulePboMatrix(usable, decisionEdge);
  const pbo = computePBO(pboMatrix);

  // Anytime-valid betting CS & e-value (Waudby-Smith & Ramdas)
  const anytimeValid = computeAnytimeValidBetting(rValues);

  // Conservative Bayesian posterior for portfolio expectancy
  const portfolioPosterior = computePortfolioPosteriorExpectancy(rValues);

  // Bayesian Online Changepoint Detection (Adams & MacKay)
  const changepoint = detectChangepointBOCPD(rValues);

  // Risk & Monte Carlo (using stationary bootstrap cautious lower bound)
  const cautiousEdgeR = statBoot.ciLow ?? bootstrap.ciLow;
  const riskRaw = computeRiskAndMonteCarlo(rValues, {
    firmDrawdownR,
    trailing: Boolean(opts.firmTrailing),
    cautiousEdgeR,
    avgWinR: coreStats.avgWinR,
    avgLossR: coreStats.avgLossR,
    wilsonLowWR: winRate.wilsonLow,
  });

  // Risk-constrained Kelly (Busseti, Ryu, Boyd) & CVaR in dollars of remaining drawdown room
  const remainingRoom = opts.remainingDrawdownRoomDollars ?? opts.firmMaxDrawdown ?? null;
  const constrainedKelly = computeRiskConstrainedKellyAndCVaR(rValues, {
    cautiousEdgeR,
    remainingDrawdownRoomDollars: remainingRoom,
  });

  // Execution metrics
  const withExcursion = usable.filter((t) => t.mfeR != null && t.maeR != null);
  const avgMfeR = withExcursion.length > 0 ? mean(withExcursion.map((t) => t.mfeR!)) : null;
  const avgMaeR = withExcursion.length > 0 ? mean(withExcursion.map((t) => t.maeR!)) : null;
  const edgeRatio = avgMfeR != null && avgMaeR != null && avgMaeR > EPS ? avgMfeR / avgMaeR : null;

  const winnerEffs = withExcursion
    .filter((t) => t.r! > EPS && t.mfeR! > EPS)
    .map((t) => clamp(t.r! / t.mfeR!, 0, 1.5));
  const exitEfficiency = mean(winnerEffs);

  const resolvedUntouched = decisionEdge.timelines.filter(
    (tl) => tl.untouchedStatus === "resolved" && tl.untouchedR != null && tl.actualR != null,
  );
  const unresolvedUntouched = decisionEdge.timelines.filter((tl) => tl.untouchedStatus === "unresolved").length;
  const actualAvgUntouched = mean(resolvedUntouched.map((tl) => tl.actualR!));
  const untouchedAvg = mean(resolvedUntouched.map((tl) => tl.untouchedR!));

  const slCounts = chronological.map((t) => t.actions.filter((a) => a.kind === "sl").length);
  const tpCounts = chronological.map((t) => t.actions.filter((a) => a.kind === "tp").length);
  const allGaps = decisionEdge.timelines.flatMap((tl) =>
    tl.actions.map((a) => a.timeSinceLastActionMs).filter((ms) => ms > 0),
  );

  const executionLocked = withExcursion.length === 0 && decisionEdge.totalDecisions === 0;
  const robustness = computeRobustness(usable.map((t) => ({ date: t.date, r: t.r! })));
  const distribution = buildRDistribution(rValues);

  // Legacy score (kept for Old vs. New comparison & existing tests)
  const score = computeMathEdgeScore({
    n: coreStats.n,
    expectancy: coreStats.expectancy,
    probAboveZero: bootstrap.probAboveZero,
    sqn: coreStats.sqn,
    riskOfRuin: riskRaw.riskOfRuin,
    first70Expectancy: robustness.first70Expectancy,
    last30Expectancy: robustness.last30Expectancy,
    withoutTop5Expectancy: robustness.withoutTop5Expectancy,
  });

  // Upgraded Math Edge Score (30 DSR · 25 Posterior LB · 20 Survival · 15 Stability · 10 Tail Risk)
  const upgradedScore = computeUpgradedMathEdgeScore({
    n: coreStats.n,
    expectancy: coreStats.expectancy,
    dsr: sharpeInference.dsr,
    posteriorLower95R: portfolioPosterior.posteriorLower95R,
    riskOfRuin: riskRaw.riskOfRuin,
    first70Expectancy: robustness.first70Expectancy,
    last30Expectancy: robustness.last30Expectancy,
    changepointStability: changepoint.stabilityScore,
    cvar95R: constrainedKelly.cvar95R,
    anytimeEdgeIsReal: anytimeValid.edgeIsReal,
    isSample: Boolean(opts.isSample),
    oldScore: score.score,
  });

  const partialReport: Omit<MathEdgeReport, "doNext"> = {
    source: opts.source,
    sourceLabel: opts.sourceLabel,
    coverage,
    decisionEdge,
    coreStats,
    bootstrap,
    winRate,
    matrices: {
      markov,
      runsTest,
      setupTimeSide,
    },
    risk: {
      ...riskRaw,
      firmDrawdownR,
      firmRuleLabel:
        opts.firmRuleLabel ?? (firmDrawdownR != null ? `${firmDrawdownR.toFixed(1)}R max DD` : "No firm rule"),
      cautiousEdgeR,
    },
    execution: {
      locked: executionLocked,
      lockReason: executionLocked ? "Record live trades to unlock" : null,
      nWithExcursion: withExcursion.length,
      avgMfeR,
      avgMaeR,
      edgeRatio,
      exitEfficiency,
      untouchedComparison: {
        nResolved: resolvedUntouched.length,
        nUnresolved: unresolvedUntouched,
        actualAvgR: actualAvgUntouched,
        untouchedAvgR: untouchedAvg,
        deltaR:
          actualAvgUntouched != null && untouchedAvg != null
            ? actualAvgUntouched - untouchedAvg
            : null,
      },
      avgSlMovesPerTrade: mean(slCounts),
      avgTpMovesPerTrade: mean(tpCounts),
      avgTimeGapMs: mean(allGaps),
      note: "Patterns only",
    },
    robustness,
    distribution,
    score,
    advanced: {
      sharpeInference,
      pbo,
      stationaryBootstrap: statBoot,
      anytimeValid,
      portfolioPosterior,
      changepoint,
      constrainedKelly,
      upgradedScore,
    },
  };

  return {
    ...partialReport,
    doNext: buildDoNext(partialReport),
  };
}

/* ------------------------------------------------------------------ */
/*  Edge Score — Risk-adjusted trading quality engine (pure, 0 UI)     */
/* ------------------------------------------------------------------ */

export interface EdgeScoreTradeLike {
  pnl: number;
  date: string;
  createdAt?: number;
}

export type EdgeScoreMetricKey =
  | "profitFactor"
  | "avgWinLoss"
  | "maxDrawdown"
  | "winRate"
  | "recoveryFactor"
  | "consistency";

export type EdgeScoreTier =
  | "No data"
  | "Developing"
  | "Consistent"
  | "Strong"
  | "Elite";

export interface EdgeScoreMetric {
  key: EdgeScoreMetricKey;
  label: string;
  shortLabel: string;
  /** Weight as integer percentage (sum across all 6 = 100). */
  weight: number;
  rawValue: number | null;
  rawDisplay: string;
  /** Normalized 0–100 sub-score (1 decimal max). */
  score: number;
  /** Concise formula readout for hover/click inspection. */
  formulaNote: string;
  /** Concise 1-line coaching hint on what moves this metric higher. */
  hint: string;
}

export interface EdgeScoreResult {
  /** Weighted total 0–100 (rounded to 1 decimal). */
  score: number;
  tier: EdgeScoreTier;
  tradeCount: number;
  /** True when at least 5 closed trades are present. */
  isReliable: boolean;
  metrics: EdgeScoreMetric[];
}

export interface ComputeEdgeScoreOptions {
  startingBalance?: number | null;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Smooth piecewise-linear curve for Profit Factor and Avg Win/Loss Ratio.
 * - >= 2.6      -> 100
 * - 2.4 .. 2.6  -> 90 .. 100
 * - 2.2 .. 2.4  -> 80 .. 90
 * - 2.0 .. 2.2  -> 70 .. 80
 * - 1.9 .. 2.0  -> 60 .. 70
 * - 1.8 .. 1.9  -> 50 .. 60
 * - 0.0 .. 1.8  -> smooth linear interpolation 0 .. 50 (no cliff)
 */
export function scoreRatioSmooth(ratio: number): number {
  if (!Number.isFinite(ratio)) return ratio > 0 ? 100 : 0;
  if (ratio <= 0) return 0;
  if (ratio >= 2.6) return 100;
  if (ratio >= 2.4) return clamp(90 + ((ratio - 2.4) / 0.2) * 10, 90, 100);
  if (ratio >= 2.2) return clamp(80 + ((ratio - 2.2) / 0.2) * 10, 80, 90);
  if (ratio >= 2.0) return clamp(70 + ((ratio - 2.0) / 0.2) * 10, 70, 80);
  if (ratio >= 1.9) return clamp(60 + ((ratio - 1.9) / 0.1) * 10, 60, 70);
  if (ratio >= 1.8) return clamp(50 + ((ratio - 1.8) / 0.1) * 10, 50, 60);
  return clamp((ratio / 1.8) * 50, 0, 50);
}

/**
 * Smooth curve for Recovery Factor (netProfit / maxDrawdownAmount).
 * - >= 3.5      -> 100
 * - 3.0 .. 3.49 -> 70 .. 89
 * - 2.5 .. 2.99 -> 60 .. 69
 * - 2.0 .. 2.49 -> 50 .. 59
 * - 1.5 .. 1.99 -> 30 .. 49
 * - 1.0 .. 1.49 -> 1 .. 29
 * - < 1.0       -> 0
 */
export function scoreRecoveryFactor(rf: number): number {
  if (!Number.isFinite(rf)) return rf > 0 ? 100 : 0;
  if (rf < 1.0) return 0;
  if (rf >= 3.5) return 100;
  if (rf >= 3.0) return clamp(70 + ((rf - 3.0) / 0.5) * 19, 70, 89);
  if (rf >= 2.5) return clamp(60 + ((rf - 2.5) / 0.5) * 9, 60, 69);
  if (rf >= 2.0) return clamp(50 + ((rf - 2.0) / 0.5) * 9, 50, 59);
  if (rf >= 1.5) return clamp(30 + ((rf - 1.5) / 0.5) * 19, 30, 49);
  return clamp(1 + ((rf - 1.0) / 0.5) * 28, 1, 29);
}

function tierFor(score: number, tradeCount: number): EdgeScoreTier {
  if (tradeCount === 0) return "No data";
  if (score >= 85) return "Elite";
  if (score >= 70) return "Strong";
  if (score >= 50) return "Consistent";
  return "Developing";
}

export function computeEdgeScore(
  trades: readonly EdgeScoreTradeLike[],
  opts?: ComputeEdgeScoreOptions,
): EdgeScoreResult {
  const closed = trades.filter((t) => t && Number.isFinite(t.pnl));
  const tradeCount = closed.length;
  const isReliable = tradeCount >= 5;

  if (tradeCount === 0) {
    const emptyMetrics: EdgeScoreMetric[] = [
      {
        key: "profitFactor",
        label: "Profit factor",
        shortLabel: "Profit factor",
        weight: 25,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Gross profit / gross loss",
        hint: "Grow total winners faster than total losers toward 2.0+.",
      },
      {
        key: "avgWinLoss",
        label: "Avg win / loss",
        shortLabel: "Avg W:L",
        weight: 20,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Average win / average loss",
        hint: "Let A+ winners run further and cut losers at invalidation.",
      },
      {
        key: "maxDrawdown",
        label: "Max drawdown",
        shortLabel: "Drawdown",
        weight: 20,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Peak-to-trough drop / peak equity",
        hint: "Cap daily and per-trade risk to keep pullbacks shallow.",
      },
      {
        key: "winRate",
        label: "Trade win %",
        shortLabel: "Win %",
        weight: 15,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Winning trades / total trades",
        hint: "Filter out B-grade setups to lift hit rate toward 60%.",
      },
      {
        key: "recoveryFactor",
        label: "Recovery factor",
        shortLabel: "Recovery",
        weight: 10,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Net profit / max drawdown",
        hint: "Compound net profit while containing your worst drawdown.",
      },
      {
        key: "consistency",
        label: "Consistency",
        shortLabel: "Consistency",
        weight: 10,
        rawValue: null,
        rawDisplay: "—",
        score: 0,
        formulaNote: "Daily P&L stability across sessions",
        hint: "Keep position sizing steady so one outlier day doesn't dominate.",
      },
    ];
    return {
      score: 0,
      tier: "No data",
      tradeCount: 0,
      isReliable: false,
      metrics: emptyMetrics,
    };
  }

  let grossProfit = 0;
  let grossLoss = 0;
  let winCount = 0;
  let lossCount = 0;

  for (const t of closed) {
    if (t.pnl > 0) {
      grossProfit += t.pnl;
      winCount += 1;
    } else if (t.pnl < 0) {
      grossLoss += Math.abs(t.pnl);
      lossCount += 1;
    }
  }

  const netProfit = grossProfit - grossLoss;

  /* ---- 1. Profit Factor (25%) ---- */
  let pfRaw: number;
  let pfDisplay: string;
  let pfScore: number;
  if (grossLoss <= 0) {
    pfRaw = grossProfit > 0 ? Infinity : 0;
    pfDisplay = grossProfit > 0 ? "∞" : "0.00";
    pfScore = grossProfit > 0 ? 100 : 0;
  } else {
    pfRaw = grossProfit / grossLoss;
    pfDisplay = pfRaw.toFixed(2);
    pfScore = scoreRatioSmooth(pfRaw);
  }

  /* ---- 2. Avg Win / Loss Ratio (20%) ---- */
  const avgWin = winCount > 0 ? grossProfit / winCount : 0;
  const avgLoss = lossCount > 0 ? grossLoss / lossCount : 0;
  let wlRaw: number;
  let wlDisplay: string;
  let wlScore: number;
  if (winCount === 0) {
    wlRaw = 0;
    wlDisplay = "0.00×";
    wlScore = 0;
  } else if (lossCount === 0) {
    wlRaw = Infinity;
    wlDisplay = "∞";
    wlScore = 100;
  } else {
    wlRaw = avgWin / avgLoss;
    wlDisplay = `${wlRaw.toFixed(2)}×`;
    wlScore = scoreRatioSmooth(wlRaw);
  }

  /* ---- 3. Max Drawdown (20%) ---- */
  const chronological = [...closed].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0),
  );
  const startBal =
    opts?.startingBalance != null && Number.isFinite(opts.startingBalance) && opts.startingBalance > 0
      ? opts.startingBalance
      : 0;
  let running = startBal;
  let peakEquity = startBal;
  let maxDrawdownAmount = 0;
  for (const t of chronological) {
    running += t.pnl;
    if (running > peakEquity) peakEquity = running;
    const dd = peakEquity - running;
    if (dd > maxDrawdownAmount) maxDrawdownAmount = dd;
  }
  const ddDenominator =
    startBal > 0
      ? Math.max(startBal, peakEquity)
      : Math.max(peakEquity, Math.abs(netProfit), maxDrawdownAmount, 1);
  const maxDrawdownPct =
    maxDrawdownAmount <= 0 ? 0 : clamp((maxDrawdownAmount / ddDenominator) * 100, 0, 100);
  const ddScore = clamp(100 - maxDrawdownPct, 0, 100);
  const ddDisplay = `${maxDrawdownPct.toFixed(1)}%`;

  /* ---- 4. Trade Win % (15%) ---- */
  const winPct = (winCount / tradeCount) * 100;
  const winScore = clamp((winPct / 60) * 100, 0, 100);
  const winDisplay = `${winPct.toFixed(1)}%`;

  /* ---- 5. Recovery Factor (10%) ---- */
  let rfRaw: number;
  let rfDisplay: string;
  let rfScore: number;
  if (maxDrawdownAmount <= 0) {
    rfRaw = netProfit > 0 ? Infinity : 0;
    rfDisplay = netProfit > 0 ? "∞" : "0.00";
    rfScore = netProfit > 0 ? 100 : 0;
  } else {
    rfRaw = netProfit / maxDrawdownAmount;
    rfDisplay = rfRaw.toFixed(2);
    rfScore = scoreRecoveryFactor(rfRaw);
  }

  /* ---- 6. Consistency (10%) ---- */
  const dailyMap = new Map<string, number>();
  for (const t of chronological) {
    dailyMap.set(t.date, (dailyMap.get(t.date) ?? 0) + t.pnl);
  }
  const dailyPnls = [...dailyMap.values()];
  let consistencyRaw: number | null;
  let consistencyDisplay: string;
  let consistencyScore: number;

  if (dailyPnls.length < 2) {
    consistencyRaw = null;
    consistencyDisplay = "N/A";
    consistencyScore = 0;
  } else {
    const avgDaily = dailyPnls.reduce((s, v) => s + v, 0) / dailyPnls.length;
    if (avgDaily <= 0) {
      consistencyRaw = 0;
      consistencyDisplay = "0%";
      consistencyScore = 0;
    } else {
      const variance =
        dailyPnls.reduce((s, v) => s + (v - avgDaily) ** 2, 0) / dailyPnls.length;
      const stdDev = Math.sqrt(variance);
      const avgAbsDaily =
        dailyPnls.reduce((s, v) => s + Math.abs(v), 0) / dailyPnls.length;
      const cv = avgAbsDaily > 0 ? stdDev / avgAbsDaily : 2;
      // Map CV smoothly: 0 -> 100, 1.0 -> 50, >= 2.0 -> 0
      consistencyScore = clamp(100 * (1 - cv / 2), 0, 100);
      consistencyRaw = round1(consistencyScore);
      consistencyDisplay = `${Math.round(consistencyScore)}%`;
    }
  }

  const metrics: EdgeScoreMetric[] = [
    {
      key: "profitFactor",
      label: "Profit factor",
      shortLabel: "Profit factor",
      weight: 25,
      rawValue: Number.isFinite(pfRaw) ? round1(pfRaw * 10) / 10 : pfRaw,
      rawDisplay: pfDisplay,
      score: round1(pfScore),
      formulaNote: `PF ${pfDisplay} (${winCount}W / ${lossCount}L)`,
      hint: "Target PF 2.0+ by cutting full-stop losers cleanly and scaling winners.",
    },
    {
      key: "avgWinLoss",
      label: "Avg win / loss",
      shortLabel: "Avg W:L",
      weight: 20,
      rawValue: Number.isFinite(wlRaw) ? round1(wlRaw * 10) / 10 : wlRaw,
      rawDisplay: wlDisplay,
      score: round1(wlScore),
      formulaNote: `Avg win / avg loss = ${wlDisplay}`,
      hint: "Aim for 1.8×+ average winner over average loser to lift expectancy.",
    },
    {
      key: "maxDrawdown",
      label: "Max drawdown",
      shortLabel: "Drawdown",
      weight: 20,
      rawValue: round1(maxDrawdownPct),
      rawDisplay: ddDisplay,
      score: round1(ddScore),
      formulaNote: `${ddDisplay} peak-to-trough drop`,
      hint: "Keep peak-to-trough drawdowns tight with strict daily loss caps.",
    },
    {
      key: "winRate",
      label: "Trade win %",
      shortLabel: "Win %",
      weight: 15,
      rawValue: round1(winPct),
      rawDisplay: winDisplay,
      score: round1(winScore),
      formulaNote: `${winCount} of ${tradeCount} trades won (${winDisplay})`,
      hint: "60%+ win rate maxes this factor — pass on low-conviction setups.",
    },
    {
      key: "recoveryFactor",
      label: "Recovery factor",
      shortLabel: "Recovery",
      weight: 10,
      rawValue: Number.isFinite(rfRaw) ? round1(rfRaw * 10) / 10 : rfRaw,
      rawDisplay: rfDisplay,
      score: round1(rfScore),
      formulaNote: `Net profit / max DD = ${rfDisplay}`,
      hint: "Reach 3.5+ recovery by compounding gains without expanding drawdown.",
    },
    {
      key: "consistency",
      label: "Consistency",
      shortLabel: "Consistency",
      weight: 10,
      rawValue: consistencyRaw,
      rawDisplay: consistencyDisplay,
      score: round1(consistencyScore),
      formulaNote:
        dailyPnls.length < 2
          ? "Needs 2+ trading days"
          : `${dailyPnls.length} sessions · stability ${consistencyDisplay}`,
      hint: "Keep daily risk uniform so returns compound steadily across sessions.",
    },
  ];

  const weighted =
    0.25 * pfScore +
    0.2 * wlScore +
    0.2 * ddScore +
    0.15 * winScore +
    0.1 * rfScore +
    0.1 * consistencyScore;

  const finalScore = round1(clamp(weighted, 0, 100));

  return {
    score: finalScore,
    tier: tierFor(finalScore, tradeCount),
    tradeCount,
    isReliable,
    metrics,
  };
}

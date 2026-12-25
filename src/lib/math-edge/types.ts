/* ------------------------------------------------------------------ */
/*  Math Edge + Decision Edge — Canonical Types & Trade Adapters       */
/* ------------------------------------------------------------------ */

import type { JournalEntry } from "@/lib/types";
import type { SimTrade } from "@/lib/backtesting/engine/order-engine";
import type {
  AnytimeValidResult,
  ChangepointResult,
  PboResult,
  PortfolioPosteriorResult,
  RiskConstrainedKellyResult,
  SharpeInferenceResult,
  StationaryBootstrapResult,
  UpgradedScoreResult,
} from "./advanced";

export type MathEdgeSourceKind = "live" | "backtest";

export interface PricePoint {
  t: number;
  p: number;
  high?: number;
  low?: number;
  close?: number;
}

export type DecisionActionType =
  | "sl_widened"
  | "sl_tightened_below_be"
  | "sl_breakeven"
  | "sl_locked_profit"
  | "tp_change"
  | "partial"
  | "add";

export const DECISION_TYPE_META: Record<
  DecisionActionType,
  { label: string; shortLabel: string; color: string; category: "sl" | "tp" | "size" }
> = {
  sl_widened: { label: "SL Widened", shortLabel: "Widened", color: "#ef4444", category: "sl" },
  sl_tightened_below_be: {
    label: "SL Tightened (Below BE)",
    shortLabel: "Tightened",
    color: "#f59e0b",
    category: "sl",
  },
  sl_breakeven: { label: "Moved to Breakeven", shortLabel: "Breakeven", color: "#eab308", category: "sl" },
  sl_locked_profit: { label: "SL Locked Profit", shortLabel: "Locked Profit", color: "#22c55e", category: "sl" },
  tp_change: { label: "TP Changed", shortLabel: "TP Move", color: "#3b82f6", category: "tp" },
  partial: { label: "Partial Exit", shortLabel: "Partial", color: "#a855f7", category: "size" },
  add: { label: "Added Size", shortLabel: "Add", color: "#06b6d4", category: "size" },
};

export interface RawTradeAction {
  id: string;
  kind: "sl" | "tp" | "partial" | "add";
  tsMs: number;
  oldPrice: number | null;
  newPrice: number | null;
  qty?: number;
  price?: number;
  marketPrice: number | null;
  fees?: number;
  sizeBefore?: number;
  sizeLeft?: number;
  bestRSoFar?: number | null;
  worstRSoFar?: number | null;
  timeSinceEntryMs?: number;
  timeSinceLastActionMs?: number | null;
  partialNumber?: number;
}

export interface MathEdgeTrade {
  id: string;
  source: MathEdgeSourceKind;
  date: string; // YYYY-MM-DD
  entryTimeMs: number;
  exitTimeMs: number;
  entryHourNy: number | null;
  instrument: string;
  direction: "long" | "short";
  setup: string | null;
  entryPrice: number;
  exitPrice: number;
  initialSl: number | null;
  initialTp: number | null;
  initialSlAddedAtMs: number | null;
  quantity: number;
  pointValue: number;
  tickSize: number;
  fees: number;
  netPnl: number;
  initialRiskMoney: number | null;
  initialRiskPoints: number | null;
  /** R = net P&L / initial risk. Null when initial risk cannot be computed without guessing. */
  r: number | null;
  mfePoints: number | null;
  maePoints: number | null;
  mfeR: number | null;
  maeR: number | null;
  pricePath: PricePoint[];
  actions: RawTradeAction[];
  hasExtensionTelemetry: boolean;
  postExitTracking?: JournalEntry["postExitTracking"];
}

export interface SourceCoverageReport {
  totalTrades: number;
  withR: number;
  excludedWithoutR: number;
  withPricePath: number;
  withOriginalSlTp: number;
  withMoveHistory: number;
  withSetup: number;
  selectionBias: {
    flagged: boolean;
    includedCount: number;
    excludedCount: number;
    includedWinRate: number | null;
    excludedWinRate: number | null;
    includedAvgPnl: number | null;
    excludedAvgPnl: number | null;
    warning: string | null;
  };
}

export interface EvaluatedDecision {
  id: string;
  tradeId: string;
  tradeDate: string;
  instrument: string;
  direction: "long" | "short";
  type: DecisionActionType;
  tsMs: number;
  timeSinceEntryMs: number;
  timeSinceLastActionMs: number;
  oldPrice: number | null;
  newPrice: number | null;
  qty: number | null;
  sizeLeft: number;
  pctClosed: number | null;
  partialNumber: number | null;
  currentR: number | null;
  bestRSoFar: number | null;
  worstRSoFar: number | null;
  distanceMovedPoints: number | null;
  distanceMovedR: number | null;
  actualResultR: number | null;
  withoutActionResultR: number | null;
  /** Value = actualResultR - withoutActionResultR. Null when unresolved. */
  valueR: number | null;
  status: "resolved" | "unresolved";
  unresolvedReason?: string;
}

export interface DecisionTypeSummary {
  type: DecisionActionType;
  label: string;
  shortLabel: string;
  color: string;
  timesUsed: number;
  resolvedCount: number;
  unresolvedCount: number;
  status: "ready" | "too_early";
  avgValueR: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  helpedCount: number;
  helpedRate: number | null;
  lossesSaved: number;
  winnersCut: number;
  netEffectR: number | null;
}

export interface DecisionHeatmapCell {
  rBucket: string;
  timeBucket: string;
  count: number;
  resolvedCount: number;
  avgValueR: number | null;
  netValueR: number | null;
}

export interface BestRuleResult {
  id: "when_to_tighten" | "when_to_breakeven" | "first_partial_size";
  title: string;
  ruleLabel: string | null;
  status: "ready" | "insufficient";
  trainCount: number;
  trainAvgR: number | null;
  testCount: number;
  testAvgR: number | null;
  heldUp: boolean | null;
  note: string;
}

export interface TradeDecisionTimeline {
  tradeId: string;
  date: string;
  instrument: string;
  direction: "long" | "short";
  actualR: number | null;
  untouchedR: number | null;
  untouchedStatus: "resolved" | "unresolved" | "no_data";
  firstPartialR: number | null;
  netDecisionValueR: number | null;
  unresolvedCount: number;
  actions: EvaluatedDecision[];
}

export interface PostExitSummary {
  trackedCount: number;
  trackingInProgressCount: number;
  unresolvedCount: number;
  breakevenCount: number;
  breakevenSavedCount: number;
  breakevenCutWinnerCount: number;
  breakevenAvgDeltaR: number | null;
  breakevenCiLow: number | null;
  breakevenCiHigh: number | null;
  breakevenNetDeltaR: number | null;
  stopOutsTotal: number;
  stopOutsHitTpCount: number;
  stopOutsHitTpRate: number | null;
  extraStopRoomP50R: number | null;
  extraStopRoomP75R: number | null;
  extraStopRoomP95R: number | null;
  earlyExitCount: number;
  avgMoneyLeftR: number | null;
  moneyLeftCiLow: number | null;
  moneyLeftCiHigh: number | null;
}

export interface DecisionEdgeReport {
  tradesEvaluated: number;
  totalTrades: number;
  totalDecisions: number;
  resolvedDecisions: number;
  unresolvedDecisions: number;
  netDecisionValueR: number | null;
  headline: string;
  byType: DecisionTypeSummary[];
  heatmap: {
    rBuckets: string[];
    timeBuckets: string[];
    cells: DecisionHeatmapCell[];
  };
  bestRules: BestRuleResult[];
  timelines: TradeDecisionTimeline[];
  firstPartialAvgR: number | null;
  firstPartialCount: number;
  postExit: PostExitSummary;
}

export interface MathEdgeScore {
  status: "ready" | "provisional" | "locked";
  score: number | null;
  cappedAt30: boolean;
  verdict: string;
  unlockMessage: string | null;
  components: {
    probPositive: { points: number; max: 30; raw: number | null };
    sqn: { points: number; max: 20; raw: number | null };
    survival: { points: number; max: 20; raw: number | null };
    recency: { points: number; max: 15; raw: number | null };
    outlierResilience: { points: number; max: 15; raw: number | null };
  };
}

export interface MathEdgeActionItem {
  id: string;
  priority: 1 | 2 | 3;
  title: string;
  evidence: string;
  impactR: number | null;
  tone: "positive" | "warning" | "danger";
}

export interface MathEdgeReport {
  source: MathEdgeSourceKind;
  sourceLabel: string;
  coverage: SourceCoverageReport;
  decisionEdge: DecisionEdgeReport;
  coreStats: {
    n: number;
    expectancy: number | null;
    median: number | null;
    variance: number | null;
    sd: number | null;
    se: number | null;
    tStat: number | null;
    skew: number | null;
    kurtosis: number | null;
    winRate: number | null;
    breakevenWinRate: number | null;
    profitFactor: number | null;
    payoffRatio: number | null;
    sqn: number | null;
    sharpe: number | null;
    sortino: number | null;
    wins: number;
    losses: number;
    breakevens: number;
    avgWinR: number | null;
    avgLossR: number | null;
  };
  bootstrap: {
    iterations: number;
    seed: number;
    dayBlocks: number;
    ciLow: number | null;
    ciHigh: number | null;
    probAboveZero: number | null;
  };
  winRate: {
    observed: number | null;
    wilsonLow: number | null;
    wilsonHigh: number | null;
    betaMean: number | null;
    betaLow: number | null;
    betaHigh: number | null;
    breakevenRate: number | null;
    probBeatsBreakeven: number | null;
  };
  matrices: {
    markov: {
      afterWin: { winPct: number | null; lossPct: number | null; n: number };
      afterLoss: { winPct: number | null; lossPct: number | null; n: number };
    };
    runsTest: {
      observedRuns: number;
      expectedRuns: number | null;
      zScore: number | null;
      pValue: number | null;
      interpretation: string;
    };
    setupTimeSide: Array<{
      setup: string;
      timeBucket: string;
      side: "long" | "short";
      n: number;
      rawExpectancy: number;
      shrunkExpectancy: number;
      posteriorSd: number;
      posteriorLower95: number;
      winRate: number;
      pValue: number | null;
      qValue: number | null;
      significant: boolean;
      lowSample: boolean;
    }>;
  };
  risk: {
    maxDrawdownR: number | null;
    drawdownPercentilesR: { p50: number; p75: number; p95: number } | null;
    maxLosingStreak: number;
    streakPercentiles: { p50: number; p75: number; p95: number } | null;
    riskOfRuin: number | null;
    firmDrawdownR: number | null;
    firmRuleLabel: string;
    monteCarloFan: Array<{
      tradeIdx: number;
      p5: number;
      p25: number;
      p50: number;
      p75: number;
      p95: number;
    }>;
    quarterKelly: number | null;
    halfKelly: number | null;
    cautiousEdgeR: number | null;
  };
  execution: {
    locked: boolean;
    lockReason: string | null;
    nWithExcursion: number;
    avgMfeR: number | null;
    avgMaeR: number | null;
    edgeRatio: number | null;
    exitEfficiency: number | null;
    untouchedComparison: {
      nResolved: number;
      nUnresolved: number;
      actualAvgR: number | null;
      untouchedAvgR: number | null;
      deltaR: number | null;
    };
    avgSlMovesPerTrade: number | null;
    avgTpMovesPerTrade: number | null;
    avgTimeGapMs: number | null;
    note: string;
  };
  robustness: {
    rolling30: Array<{ index: number; date: string; expectancy: number }>;
    first70Expectancy: number | null;
    last30Expectancy: number | null;
    first70Count: number;
    last30Count: number;
    withoutTop5Expectancy: number | null;
    withoutTop5Removed: number;
    tradesStillNeeded: number | null;
  };
  distribution: {
    histogram: Array<{ binCenter: number; count: number; normalDensity: number }>;
    rValues: number[];
  };
  score: MathEdgeScore;
  advanced: {
    sharpeInference: SharpeInferenceResult;
    pbo: PboResult;
    stationaryBootstrap: StationaryBootstrapResult;
    anytimeValid: AnytimeValidResult;
    portfolioPosterior: PortfolioPosteriorResult;
    changepoint: ChangepointResult;
    constrainedKelly: RiskConstrainedKellyResult;
    upgradedScore: UpgradedScoreResult;
  };
  doNext: MathEdgeActionItem[];
}

/* ------------------------------------------------------------------ */
/*  Adapters: JournalEntry (Live Extension) & SimTrade (Backtest)      */
/* ------------------------------------------------------------------ */

const DEFAULT_TICK_SIZE = 0.25;

function parseNyHour(entryTime?: string | null, tsMs?: number): number | null {
  if (entryTime && /^\d{1,2}:\d{2}/.test(entryTime.trim())) {
    const h = Number(entryTime.trim().split(":")[0]);
    if (Number.isFinite(h) && h >= 0 && h <= 23) return h;
  }
  if (tsMs != null && Number.isFinite(tsMs)) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "2-digit",
        hour12: false,
      }).formatToParts(new Date(tsMs));
      const h = Number(parts.find((p) => p.type === "hour")?.value);
      if (Number.isFinite(h)) return h % 24;
    } catch {
      return null;
    }
  }
  return null;
}

function cleanSetupName(raw?: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    lower === "vest auto-capture" ||
    lower === "tradingview auto-capture" ||
    lower === "auto-capture" ||
    lower === "unknown"
  ) {
    return null;
  }
  return s;
}

export function adaptJournalEntryToMathEdge(entry: JournalEntry): MathEdgeTrade | null {
  if (!entry || (entry.direction !== "long" && entry.direction !== "short")) return null;
  const exec = entry.execution;
  const cs = entry.captureSource;
  const sign = entry.direction === "long" ? 1 : -1;

  const entryPrice = exec?.initialEntryPrice ?? entry.entryPrice ?? null;
  const exitPrice = exec?.finalExitPrice ?? entry.exitPrice ?? null;
  if (entryPrice == null || !Number.isFinite(entryPrice)) return null;

  const entryTimeMs =
    cs?.entryTimeMs ??
    exec?.entries?.[0]?.tsMs ??
    entry.createdAt ??
    Date.parse(`${entry.date}T13:30:00Z`);
  const exitTimeMs =
    cs?.exitTimeMs ??
    (entry.holdMinutes != null ? entryTimeMs + entry.holdMinutes * 60_000 : entryTimeMs + 60_000);

  const quantity = exec?.totalQuantity ?? entry.quantity ?? entry.size ?? 1;
  const pointValue = cs?.pointValue ?? 1;
  const tickSize = cs?.tickSize ?? DEFAULT_TICK_SIZE;
  const fees = exec?.result?.fees ?? entry.fees ?? 0;
  const netPnl = exec?.result?.netPnl ?? entry.pnl;

  const initialSl = exec?.riskPlan?.initialSl ?? entry.initialStopLoss ?? null;
  const initialTp = exec?.riskPlan?.initialTp ?? entry.initialTakeProfit ?? entry.takeProfit ?? null;
  const initialSlAddedAtMs = exec?.riskPlan?.initialSlAddedAtMs ?? null;

  let initialRiskPoints: number | null = exec?.riskPlan?.initialRiskPoints ?? null;
  let initialRiskMoney: number | null = exec?.riskPlan?.initialRiskMoney ?? null;

  if (initialRiskPoints == null && initialSl != null) {
    const pts = (entryPrice - initialSl) * sign;
    if (pts > 1e-8) initialRiskPoints = pts;
  }
  if (initialRiskMoney == null && initialRiskPoints != null && quantity > 0 && pointValue > 0) {
    initialRiskMoney = initialRiskPoints * quantity * pointValue;
  }

  // R = net P&L / initial risk. Exclude trades without valid initial risk (never invent).
  const r =
    initialRiskMoney != null && initialRiskMoney > 1e-8 && Number.isFinite(netPnl)
      ? netPnl / initialRiskMoney
      : null;

  const mfePoints = exec?.result?.mfe?.points ?? null;
  const maePoints = exec?.result?.mae?.points ?? null;
  const mfeR =
    mfePoints != null && initialRiskPoints != null && initialRiskPoints > 1e-8
      ? mfePoints / initialRiskPoints
      : null;
  const maeR =
    maePoints != null && initialRiskPoints != null && initialRiskPoints > 1e-8
      ? Math.abs(maePoints) / initialRiskPoints
      : null;

  // Price path from extension or trade-lifecycle
  const pricePath: PricePoint[] = [];
  if (Array.isArray(exec?.pricePath) && exec.pricePath.length > 0) {
    for (const pt of exec.pricePath) {
      if (pt && Number.isFinite(pt.t) && Number.isFinite(pt.p)) {
        pricePath.push({ t: pt.t, p: pt.p });
      }
    }
  } else if (Array.isArray(entry.pricePath) && entry.pricePath.length > 0) {
    for (const pt of entry.pricePath) {
      const t = (pt as unknown as { t?: number; time?: number }).t ?? (pt as unknown as { time?: number }).time;
      const close = (pt as unknown as { close?: number; p?: number }).close ?? (pt as unknown as { p?: number }).p;
      if (t != null && close != null && Number.isFinite(t) && Number.isFinite(close)) {
        pricePath.push({
          t,
          p: close,
          high: (pt as unknown as { high?: number }).high,
          low: (pt as unknown as { low?: number }).low,
          close,
        });
      }
    }
  }

  // Merge all extension actions chronologically (first SL/TP placement is Initial Stop/TP, NOT a move)
  const actions: RawTradeAction[] = [];
  if (exec) {
    (exec.slModifications ?? []).forEach((m, i) => {
      if (m.cancelled) return;
      const oldPrice = m.fromPrice ?? m.oldPrice ?? null;
      const newPrice = m.toPrice ?? m.newPrice ?? null;
      const posRel = (m as { positionRelativeToEntry?: string }).positionRelativeToEntry;
      if (oldPrice == null || posRel === "initial") return;
      actions.push({
        id: `${entry.id}_sl_${i + 1}`,
        kind: "sl",
        tsMs: m.commitTime ?? m.tsMs,
        oldPrice,
        newPrice,
        marketPrice: m.marketPrice ?? null,
        sizeLeft: m.sizeLeft,
        bestRSoFar: m.bestRSoFar ?? null,
        worstRSoFar: m.worstRSoFar ?? null,
        timeSinceEntryMs: m.timeSinceEntryMs,
        timeSinceLastActionMs: m.timeSinceLastActionMs ?? null,
      });
    });
    (exec.tpModifications ?? []).forEach((m, i) => {
      if (m.cancelled) return;
      const oldPrice = m.fromPrice ?? m.oldPrice ?? null;
      const newPrice = m.toPrice ?? m.newPrice ?? null;
      if (oldPrice == null) return;
      actions.push({
        id: `${entry.id}_tp_${i + 1}`,
        kind: "tp",
        tsMs: m.commitTime ?? m.tsMs,
        oldPrice,
        newPrice,
        marketPrice: m.marketPrice ?? null,
        sizeLeft: m.sizeLeft,
        bestRSoFar: m.bestRSoFar ?? null,
        worstRSoFar: m.worstRSoFar ?? null,
        timeSinceEntryMs: m.timeSinceEntryMs,
        timeSinceLastActionMs: m.timeSinceLastActionMs ?? null,
      });
    });
    (exec.partials ?? []).forEach((p, i) => {
      actions.push({
        id: `${entry.id}_partial_${i + 1}`,
        kind: "partial",
        tsMs: p.tsMs,
        oldPrice: null,
        newPrice: p.price,
        price: p.price,
        qty: p.qty,
        marketPrice: p.price,
        fees: p.fees ?? 0,
        sizeBefore: p.sizeBefore,
        sizeLeft: p.sizeLeft,
        bestRSoFar: p.bestRSoFar ?? null,
        worstRSoFar: p.worstRSoFar ?? null,
        timeSinceEntryMs: p.timeSinceEntryMs,
        timeSinceLastActionMs: p.timeSinceLastActionMs ?? null,
        partialNumber: p.partialNumber ?? i + 1,
      });
    });
    (exec.scaleIns ?? []).forEach((a, i) => {
      actions.push({
        id: `${entry.id}_add_${i + 1}`,
        kind: "add",
        tsMs: a.tsMs,
        oldPrice: null,
        newPrice: a.price,
        price: a.price,
        qty: a.qty,
        marketPrice: a.marketPrice ?? a.price,
        sizeBefore: a.sizeBefore,
        sizeLeft: a.sizeLeft,
        bestRSoFar: a.bestRSoFar ?? null,
        worstRSoFar: a.worstRSoFar ?? null,
        timeSinceEntryMs: a.timeSinceEntryMs,
        timeSinceLastActionMs: a.timeSinceLastActionMs ?? null,
      });
    });
  }
  actions.sort((a, b) => a.tsMs - b.tsMs);

  return {
    id: entry.id,
    source: "live",
    date: entry.date,
    entryTimeMs,
    exitTimeMs,
    entryHourNy: parseNyHour(entry.entryTime, entryTimeMs),
    instrument: entry.instrument,
    direction: entry.direction,
    setup: cleanSetupName(entry.setup),
    entryPrice,
    exitPrice: exitPrice ?? entryPrice,
    initialSl,
    initialTp,
    initialSlAddedAtMs,
    quantity,
    pointValue,
    tickSize,
    fees,
    netPnl,
    initialRiskMoney,
    initialRiskPoints,
    r,
    mfePoints,
    maePoints,
    mfeR,
    maeR,
    pricePath,
    actions,
    hasExtensionTelemetry: Boolean(cs?.capturedAutomatically && exec),
    postExitTracking: entry.postExitTracking,
  };
}

export function adaptSimTradeToMathEdge(trade: SimTrade, pointValue = 1, tickSize = 0.25): MathEdgeTrade | null {
  if (!trade || (trade.side !== "buy" && trade.side !== "sell")) return null;
  const direction: "long" | "short" = trade.side === "buy" ? "long" : "short";
  const sign = direction === "long" ? 1 : -1;
  const entryTimeMs = trade.entryTime * 1000;
  const exitTimeMs = (trade.exitTime ?? trade.entryTime) * 1000;
  const initialSl = trade.initialStopLoss ?? null;
  const initialTp = trade.initialTakeProfit ?? null;
  const initialRiskPoints =
    initialSl != null && (trade.entryPrice - initialSl) * sign > 1e-8
      ? (trade.entryPrice - initialSl) * sign
      : null;
  const initialRiskMoney =
    initialRiskPoints != null && trade.quantity > 0 && pointValue > 0
      ? initialRiskPoints * trade.quantity * pointValue
      : null;
  const r =
    initialRiskMoney != null && initialRiskMoney > 1e-8
      ? trade.netPnl / initialRiskMoney
      : null;

  const actions: RawTradeAction[] = (trade.events ?? [])
    .filter((ev) => {
      if (ev.type === "sl_change" || ev.type === "tp_change") return ev.oldPrice != null;
      return ev.type === "partial_exit" || ev.type === "add";
    })
    .map((ev, i) => ({
      id: `${trade.id}_ev_${i + 1}`,
      kind:
        ev.type === "sl_change"
          ? "sl"
          : ev.type === "tp_change"
            ? "tp"
            : ev.type === "partial_exit"
              ? "partial"
              : "add",
      tsMs: ev.marketTime * 1000,
      oldPrice: ev.oldPrice ?? null,
      newPrice: ev.newPrice ?? null,
      price: ev.newPrice ?? ev.price ?? undefined,
      qty: ev.quantity,
      marketPrice: ev.price ?? null,
      sizeLeft: ev.remainingQty,
    }));

  const date = new Date(entryTimeMs).toISOString().slice(0, 10);
  const denomMoney = initialRiskMoney != null && initialRiskMoney > 1e-8 ? initialRiskMoney : null;
  return {
    id: trade.id,
    source: "backtest",
    date,
    entryTimeMs,
    exitTimeMs,
    entryHourNy: parseNyHour(null, entryTimeMs),
    instrument: trade.symbol,
    direction,
    setup: cleanSetupName(trade.setupName),
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice ?? trade.entryPrice,
    initialSl,
    initialTp,
    initialSlAddedAtMs: trade.initialStopLossAddedAt ?? null,
    quantity: trade.quantity,
    pointValue,
    tickSize,
    fees: (trade.commission ?? 0) + (trade.fees ?? 0),
    netPnl: trade.netPnl,
    initialRiskMoney,
    initialRiskPoints,
    r,
    mfePoints: trade.mfe != null && pointValue > 0 && trade.quantity > 0 ? trade.mfe / (pointValue * trade.quantity) : null,
    maePoints: trade.mae != null && pointValue > 0 && trade.quantity > 0 ? trade.mae / (pointValue * trade.quantity) : null,
    mfeR: trade.mfe != null && denomMoney != null ? trade.mfe / denomMoney : null,
    maeR: trade.mae != null && denomMoney != null ? Math.abs(trade.mae) / denomMoney : null,
    pricePath: [],
    actions,
    hasExtensionTelemetry: false,
  };
}

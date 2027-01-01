import type { EquityPoint, JournalEntry } from "../types";
import { parseClockMinutes, sortEntriesChronologically } from "../stats-behaviour";

/* ------------------------------------------------------------------ */
/*  Counterfactual "What-If" Rule Lab — Pure Quantitative Engine       */
/*  - Never trims/clamps the P&L of a trade that crossed a limit.      */
/*  - Skipped trades do not count toward subsequent rules that day.    */
/*  - Never divides by zero or invents missing values (returns null).  */
/* ------------------------------------------------------------------ */

export interface WhatIfRules {
  /** Stop trading for the rest of the day once realized daily P&L <= -limit. */
  maxDailyLossUsd?: number | null;
  /** Stop trading for the rest of the day once realized daily P&L >= cap. */
  dailyProfitCapUsd?: number | null;
  /** Maximum number of trades allowed per trading day. */
  maxTradesPerDay?: number | null;
  /** Stop trading for the rest of the day after N consecutive losing trades. */
  stopAfterConsecutiveLosses?: number | null;
  /** Skip any trade entered within N minutes after a losing trade on the same day. */
  minWaitAfterLossMinutes?: number | null;
}

export interface TradeSetMetrics {
  totalUsd: number;
  totalR: number;
  tradeCount: number;
  dayCount: number;
  maxDrawdownUsd: number;
  maxDrawdownR: number;
  profitFactor: number | null;
  avgR: number | null;
  rCount: number;
  winRate: number | null;
}

export interface DailyComparisonPoint {
  date: string;
  actualPnl: number;
  simulatedPnl: number;
  deltaPnl: number;
  actualR: number;
  simulatedR: number;
  deltaR: number;
  actualEquity: number;
  simulatedEquity: number;
  /** Non-positive drawdown from running peak (<= 0). */
  actualDrawdown: number;
  /** Non-positive drawdown from running peak (<= 0). */
  simulatedDrawdown: number;
  totalTrades: number;
  skippedTrades: number;
  changed: boolean;
}

export interface WhatIfResult {
  baseline: EquityPoint[];
  replayed: EquityPoint[];
  baselineTotalUsd: number;
  replayedTotalUsd: number;
  deltaUsd: number;
  baselineTotalR: number;
  replayedTotalR: number;
  deltaR: number;
  actualMetrics: TradeSetMetrics;
  simulatedMetrics: TradeSetMetrics;
  dailyComparison: DailyComparisonPoint[];
  keptTradeIds: string[];
  keptEntries: JournalEntry[];
  skippedTradeIds: string[];
  daysChanged: number;
}

export type ConfidenceVerdict = "proven" | "not_proven" | "low_data";

export interface BootstrapConfidence {
  verdict: ConfidenceVerdict;
  ciLow: number | null;
  ciHigh: number | null;
  mean: number | null;
  iterations: number;
  daysTotal: number;
  daysChanged: number;
}

export interface BestTestedResult {
  rules: WhatIfRules;
  trainDays: number;
  testDays: number;
  inSampleDeltaUsd: number;
  outOfSampleDeltaUsd: number;
  outOfSampleDaysChanged: number;
  outOfSampleTradesSkipped: number;
  outOfSampleConfidence: BootstrapConfidence;
  foundImprovement: boolean;
}

export interface StopTargetCell {
  stopUsd: number | null;
  targetUsd: number | null;
  replayedTotalUsd: number;
  deltaUsd: number;
  daysChanged: number;
  isBest: boolean;
}

export interface StopTargetMatrix {
  stopLevels: (number | null)[];
  targetLevels: (number | null)[];
  rows: StopTargetCell[][];
  bestCell: StopTargetCell | null;
}

export interface StopForDayTrade {
  id: string;
  instrument: string;
  direction: "long" | "short" | null;
  entryTime?: string;
  pnl: number;
  skipped: boolean;
}

export interface StopForDayChangedDay {
  date: string;
  actualPnl: number;
  simulatedPnl: number;
  deltaPnl: number;
  skippedCount: number;
  totalTrades: number;
  trades: StopForDayTrade[];
}

export interface StopForDayAnalysis {
  stopUsd: number | null;
  targetUsd: number | null;
  lossesAvoidedUsd: number;
  winnersMissedUsd: number;
  resultUsd: number;
  daysChanged: number;
  totalDays: number;
  skippedCount: number;
  changedDays: StopForDayChangedDay[];
}

export type EmpiricalDrawdownMode = "static" | "eod" | "intraday";

export interface EmpiricalFirmRules {
  targetUsd: number;
  maxDrawdownUsd: number;
  drawdownMode: EmpiricalDrawdownMode;
  lockProfitUsd?: number | null;
  dailyLossLimitUsd?: number | null;
}

export interface EmpiricalRiskRung {
  riskUsd: number;
  passPct: number;
  failPct: number;
  unfinishedPct: number;
  medianDaysToPass: number | null;
}

export interface EmpiricalRiskLadderResult {
  rungs: EmpiricalRiskRung[];
  rSampleCount: number;
  avgTradesPerDay: number | null;
  runs: number;
  maxDays: number;
  assumptions: string[];
}

/* ------------------------------------------------------------------ */
/*  Deterministic Mulberry32 PRNG                                      */
/* ------------------------------------------------------------------ */

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/* ------------------------------------------------------------------ */
/*  Paired metrics computed identically on any trade set               */
/* ------------------------------------------------------------------ */

export function computeTradeSetMetrics(
  entries: JournalEntry[],
  startingEquity = 0,
): TradeSetMetrics {
  const byDayUsd = new Map<string, number>();
  const byDayR = new Map<string, number>();

  let totalUsd = 0;
  let totalR = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let decided = 0;
  let rSum = 0;
  let rCount = 0;

  for (const e of entries) {
    totalUsd += e.pnl;
    byDayUsd.set(e.date, (byDayUsd.get(e.date) ?? 0) + e.pnl);

    if (e.pnl > 0) {
      grossProfit += e.pnl;
      wins += 1;
      decided += 1;
    } else if (e.pnl < 0) {
      grossLoss += Math.abs(e.pnl);
      decided += 1;
    }

    if (e.rr != null && Number.isFinite(e.rr)) {
      totalR += e.rr;
      rSum += e.rr;
      rCount += 1;
      byDayR.set(e.date, (byDayR.get(e.date) ?? 0) + e.rr);
    }
  }

  const dates = [...byDayUsd.keys()].sort((a, b) => a.localeCompare(b));

  let eq = startingEquity;
  let peakEq = startingEquity;
  let maxDrawdownUsd = 0;
  for (const date of dates) {
    eq += byDayUsd.get(date) ?? 0;
    if (eq > peakEq) peakEq = eq;
    const dd = peakEq - eq;
    if (dd > maxDrawdownUsd) maxDrawdownUsd = dd;
  }

  const rDates = [...byDayR.keys()].sort((a, b) => a.localeCompare(b));
  let rEq = 0;
  let peakR = 0;
  let maxDrawdownR = 0;
  for (const date of rDates) {
    rEq += byDayR.get(date) ?? 0;
    if (rEq > peakR) peakR = rEq;
    const dd = peakR - rEq;
    if (dd > maxDrawdownR) maxDrawdownR = dd;
  }

  const profitFactor =
    entries.length > 0 && grossLoss > 0 ? grossProfit / grossLoss : null;
  const avgR = rCount > 0 ? rSum / rCount : null;
  const winRate = decided > 0 ? wins / decided : null;

  return {
    totalUsd: round2(totalUsd),
    totalR: round2(totalR),
    tradeCount: entries.length,
    dayCount: dates.length,
    maxDrawdownUsd: round2(maxDrawdownUsd),
    maxDrawdownR: round2(maxDrawdownR),
    profitFactor,
    avgR,
    rCount,
    winRate,
  };
}

function buildDailyCurveFromDates(
  dates: string[],
  byDay: Map<string, number>,
  startingEquity: number,
): EquityPoint[] {
  let equity = startingEquity;
  return dates.map((date) => {
    const pnl = byDay.get(date) ?? 0;
    equity += pnl;
    return { date, pnl: round2(pnl), equity: round2(equity) };
  });
}

/* ------------------------------------------------------------------ */
/*  Core Replay Engine (never trims breaching trade P&L)               */
/* ------------------------------------------------------------------ */

/**
 * Replay historical trades in chronological time order with all active daily
 * rules applied simultaneously.
 * - Once a stop triggers, subsequent trades that day are skipped.
 * - The breaching trade itself is NEVER trimmed or clamped.
 * - Skipped trades do not count toward trade count, P&L, loss streak, or cooldown.
 */
export function whatIfReplay(
  entries: JournalEntry[],
  rules: WhatIfRules,
  startingEquity = 0,
): WhatIfResult {
  const sorted = sortEntriesChronologically(entries);
  const kept: JournalEntry[] = [];
  const skippedTradeIds: string[] = [];

  const actualByDayUsd = new Map<string, number>();
  const actualByDayR = new Map<string, number>();
  const simByDayUsd = new Map<string, number>();
  const simByDayR = new Map<string, number>();
  const totalTradesByDay = new Map<string, number>();
  const skippedTradesByDay = new Map<string, number>();

  let activeDate = "";
  let dayPnl = 0;
  let dayTrades = 0;
  let consecutiveLosses = 0;
  let dayHalted = false;
  let lastLossExitMin: number | null = null;

  for (const e of sorted) {
    if (e.date !== activeDate) {
      activeDate = e.date;
      dayPnl = 0;
      dayTrades = 0;
      consecutiveLosses = 0;
      dayHalted = false;
      lastLossExitMin = null;
    }

    actualByDayUsd.set(e.date, (actualByDayUsd.get(e.date) ?? 0) + e.pnl);
    if (e.rr != null && Number.isFinite(e.rr)) {
      actualByDayR.set(e.date, (actualByDayR.get(e.date) ?? 0) + e.rr);
    }
    totalTradesByDay.set(e.date, (totalTradesByDay.get(e.date) ?? 0) + 1);

    let skip = dayHalted;

    if (
      !skip &&
      rules.maxTradesPerDay != null &&
      rules.maxTradesPerDay > 0 &&
      dayTrades >= rules.maxTradesPerDay
    ) {
      skip = true;
    }

    if (
      !skip &&
      rules.minWaitAfterLossMinutes != null &&
      rules.minWaitAfterLossMinutes > 0 &&
      lastLossExitMin !== null
    ) {
      const currEntryMin = parseClockMinutes(e.entryTime);
      if (
        currEntryMin !== null &&
        currEntryMin >= lastLossExitMin &&
        currEntryMin - lastLossExitMin < rules.minWaitAfterLossMinutes
      ) {
        skip = true;
      }
    }

    if (skip) {
      skippedTradeIds.push(e.id);
      skippedTradesByDay.set(e.date, (skippedTradesByDay.get(e.date) ?? 0) + 1);
      continue;
    }

    // Trade is kept at its exact realized P&L and R — never trimmed.
    kept.push(e);
    dayTrades += 1;
    dayPnl += e.pnl;

    simByDayUsd.set(e.date, (simByDayUsd.get(e.date) ?? 0) + e.pnl);
    if (e.rr != null && Number.isFinite(e.rr)) {
      simByDayR.set(e.date, (simByDayR.get(e.date) ?? 0) + e.rr);
    }

    if (e.pnl < 0) {
      consecutiveLosses += 1;
      lastLossExitMin = parseClockMinutes(e.exitTime) ?? parseClockMinutes(e.entryTime);
    } else if (e.pnl > 0) {
      consecutiveLosses = 0;
    }

    if (
      rules.maxDailyLossUsd != null &&
      rules.maxDailyLossUsd > 0 &&
      dayPnl <= -rules.maxDailyLossUsd
    ) {
      dayHalted = true;
    }
    if (
      rules.dailyProfitCapUsd != null &&
      rules.dailyProfitCapUsd > 0 &&
      dayPnl >= rules.dailyProfitCapUsd
    ) {
      dayHalted = true;
    }
    if (
      rules.stopAfterConsecutiveLosses != null &&
      rules.stopAfterConsecutiveLosses > 0 &&
      consecutiveLosses >= rules.stopAfterConsecutiveLosses
    ) {
      dayHalted = true;
    }
  }

  const dates = [...actualByDayUsd.keys()].sort((a, b) => a.localeCompare(b));
  const baseline = buildDailyCurveFromDates(dates, actualByDayUsd, startingEquity);
  const replayed = buildDailyCurveFromDates(dates, simByDayUsd, startingEquity);

  let actEq = startingEquity;
  let actPeak = startingEquity;
  let simEq = startingEquity;
  let simPeak = startingEquity;
  let daysChanged = 0;

  const dailyComparison: DailyComparisonPoint[] = dates.map((date) => {
    const actualPnl = round2(actualByDayUsd.get(date) ?? 0);
    const simulatedPnl = round2(simByDayUsd.get(date) ?? 0);
    const deltaPnl = round2(simulatedPnl - actualPnl);

    const actualR = round2(actualByDayR.get(date) ?? 0);
    const simulatedR = round2(simByDayR.get(date) ?? 0);
    const deltaR = round2(simulatedR - actualR);

    actEq = round2(actEq + actualPnl);
    if (actEq > actPeak) actPeak = actEq;
    const actualDrawdown = round2(actEq - actPeak); // <= 0

    simEq = round2(simEq + simulatedPnl);
    if (simEq > simPeak) simPeak = simEq;
    const simulatedDrawdown = round2(simEq - simPeak); // <= 0

    const totalTrades = totalTradesByDay.get(date) ?? 0;
    const skippedTrades = skippedTradesByDay.get(date) ?? 0;
    const changed = skippedTrades > 0 || Math.abs(deltaPnl) > 0.005;
    if (changed) daysChanged += 1;

    return {
      date,
      actualPnl,
      simulatedPnl,
      deltaPnl,
      actualR,
      simulatedR,
      deltaR,
      actualEquity: actEq,
      simulatedEquity: simEq,
      actualDrawdown,
      simulatedDrawdown,
      totalTrades,
      skippedTrades,
      changed,
    };
  });

  const actualMetrics = computeTradeSetMetrics(sorted, startingEquity);
  const simulatedMetrics = computeTradeSetMetrics(kept, startingEquity);

  const baselineTotalUsd = actualMetrics.totalUsd;
  const replayedTotalUsd = simulatedMetrics.totalUsd;
  const deltaUsd = round2(replayedTotalUsd - baselineTotalUsd);
  const baselineTotalR = actualMetrics.totalR;
  const replayedTotalR = simulatedMetrics.totalR;
  const deltaR = round2(replayedTotalR - baselineTotalR);

  return {
    baseline,
    replayed,
    baselineTotalUsd,
    replayedTotalUsd,
    deltaUsd,
    baselineTotalR,
    replayedTotalR,
    deltaR,
    actualMetrics,
    simulatedMetrics,
    dailyComparison,
    keptTradeIds: kept.map((e) => e.id),
    keptEntries: kept,
    skippedTradeIds,
    daysChanged,
  };
}

/* ------------------------------------------------------------------ */
/*  Whole-Day Bootstrap Confidence (10,000 seeded resamples)           */
/* ------------------------------------------------------------------ */

export function bootstrapDeltaConfidence(
  dailyDeltas: number[],
  daysChanged: number,
  options?: { iterations?: number; seed?: number; minChangedDays?: number },
): BootstrapConfidence {
  const iterations = Math.max(100, Math.round(options?.iterations ?? 10000));
  const seed = options?.seed ?? 20260401;
  const minChangedDays = options?.minChangedDays ?? 20;
  const n = dailyDeltas.length;

  if (n === 0) {
    return {
      verdict: "low_data",
      ciLow: null,
      ciHigh: null,
      mean: null,
      iterations,
      daysTotal: 0,
      daysChanged: 0,
    };
  }

  const rng = createSeededRng(seed);
  const totals = new Float64Array(iterations);
  let sumAll = 0;

  for (let i = 0; i < iterations; i++) {
    let total = 0;
    for (let j = 0; j < n; j++) {
      const idx = Math.floor(rng() * n);
      total += dailyDeltas[idx]!;
    }
    totals[i] = total;
    sumAll += total;
  }

  totals.sort();

  const lowIdx = Math.floor(iterations * 0.025);
  const highIdx = Math.min(iterations - 1, Math.floor(iterations * 0.975));
  const ciLow = round2(totals[lowIdx]!);
  const ciHigh = round2(totals[highIdx]!);
  const mean = round2(sumAll / iterations);

  let verdict: ConfidenceVerdict;
  if (daysChanged < minChangedDays) {
    verdict = "low_data";
  } else if (ciLow <= 0 && ciHigh >= 0) {
    verdict = "not_proven";
  } else {
    verdict = "proven";
  }

  return {
    verdict,
    ciLow,
    ciHigh,
    mean,
    iterations,
    daysTotal: n,
    daysChanged,
  };
}

/* ------------------------------------------------------------------ */
/*  70 / 30 Out-of-Sample "Best Tested" Rule Discovery                 */
/* ------------------------------------------------------------------ */

function niceGridValues(maxVal: number, fracs: number[]): number[] {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return [];
  const step =
    maxVal <= 40
      ? 5
      : maxVal <= 120
        ? 10
        : maxVal <= 350
          ? 25
          : maxVal <= 1200
            ? 50
            : maxVal <= 4000
              ? 100
              : 250;
  const out: number[] = [];
  for (const f of fracs) {
    const v = Math.max(step, Math.round((maxVal * f) / step) * step);
    if (out.length === 0 || v > out[out.length - 1]!) out.push(v);
  }
  return out;
}

/**
 * Choose the highest-impact rule set on the first 70% of chronological trading
 * days, then evaluate it strictly out-of-sample on the final 30% of days.
 */
export function findBestTestedRules(
  entries: JournalEntry[],
  startingEquity = 0,
  options?: { trainRatio?: number; seed?: number },
): BestTestedResult {
  const sorted = sortEntriesChronologically(entries);
  const uniqueDates = [...new Set(sorted.map((e) => e.date))].sort((a, b) => a.localeCompare(b));
  const trainRatio = options?.trainRatio ?? 0.7;

  if (uniqueDates.length < 3) {
    return {
      rules: {},
      trainDays: uniqueDates.length,
      testDays: 0,
      inSampleDeltaUsd: 0,
      outOfSampleDeltaUsd: 0,
      outOfSampleDaysChanged: 0,
      outOfSampleTradesSkipped: 0,
      outOfSampleConfidence: {
        verdict: "low_data",
        ciLow: null,
        ciHigh: null,
        mean: null,
        iterations: 10000,
        daysTotal: 0,
        daysChanged: 0,
      },
      foundImprovement: false,
    };
  }

  const splitIdx = Math.max(1, Math.min(uniqueDates.length - 1, Math.floor(uniqueDates.length * trainRatio)));
  const trainDateSet = new Set(uniqueDates.slice(0, splitIdx));
  const testDateSet = new Set(uniqueDates.slice(splitIdx));

  const trainEntries = sorted.filter((e) => trainDateSet.has(e.date));
  const testEntries = sorted.filter((e) => testDateSet.has(e.date));

  // Derive candidate levels strictly from trainEntries (zero lookahead)
  let trainMaxLoss = 0;
  let trainMaxProfit = 0;
  const trainByDay = new Map<string, JournalEntry[]>();
  for (const e of trainEntries) {
    const arr = trainByDay.get(e.date);
    if (arr) arr.push(e);
    else trainByDay.set(e.date, [e]);
  }
  for (const dayList of trainByDay.values()) {
    let cum = 0;
    for (const e of dayList) {
      cum += e.pnl;
      if (cum < 0 && -cum > trainMaxLoss) trainMaxLoss = -cum;
      if (cum > 0 && cum > trainMaxProfit) trainMaxProfit = cum;
    }
  }

  const stopVals = niceGridValues(trainMaxLoss, [0.3, 0.5, 0.7, 0.9]);
  const capVals = niceGridValues(trainMaxProfit, [0.35, 0.55, 0.75, 0.9]);
  const maxTradeVals = [1, 2, 3, 4];
  const consecVals = [1, 2, 3];
  const cooldownVals = [15, 30, 45, 60];

  const candidates: WhatIfRules[] = [];
  for (const s of stopVals) candidates.push({ maxDailyLossUsd: s });
  for (const c of capVals) candidates.push({ dailyProfitCapUsd: c });
  for (const m of maxTradeVals) candidates.push({ maxTradesPerDay: m });
  for (const k of consecVals) candidates.push({ stopAfterConsecutiveLosses: k });
  for (const w of cooldownVals) candidates.push({ minWaitAfterLossMinutes: w });
  // Pairwise Stop x Target
  for (const s of stopVals) {
    for (const c of capVals) {
      candidates.push({ maxDailyLossUsd: s, dailyProfitCapUsd: c });
    }
  }
  // Stop x Max trades & Stop x Consec losses
  for (const s of stopVals) {
    for (const m of [2, 3]) candidates.push({ maxDailyLossUsd: s, maxTradesPerDay: m });
    for (const k of [1, 2]) candidates.push({ maxDailyLossUsd: s, stopAfterConsecutiveLosses: k });
  }

  let bestRules: WhatIfRules = {};
  let bestTrainDelta = 0;
  let foundImprovement = false;

  for (const cand of candidates) {
    const res = whatIfReplay(trainEntries, cand, startingEquity);
    if (res.skippedTradeIds.length > 0 && res.deltaUsd > bestTrainDelta) {
      bestTrainDelta = res.deltaUsd;
      bestRules = cand;
      foundImprovement = true;
    }
  }

  const oosReplay = whatIfReplay(testEntries, bestRules, startingEquity);
  const oosDeltas = oosReplay.dailyComparison.map((d) => d.deltaPnl);
  const oosConfidence = bootstrapDeltaConfidence(oosDeltas, oosReplay.daysChanged, {
    iterations: 10000,
    seed: options?.seed ?? 20260401,
    minChangedDays: 20,
  });

  return {
    rules: bestRules,
    trainDays: trainDateSet.size,
    testDays: testDateSet.size,
    inSampleDeltaUsd: round2(bestTrainDelta),
    outOfSampleDeltaUsd: oosReplay.deltaUsd,
    outOfSampleDaysChanged: oosReplay.daysChanged,
    outOfSampleTradesSkipped: oosReplay.skippedTradeIds.length,
    outOfSampleConfidence: oosConfidence,
    foundImprovement,
  };
}

/* ------------------------------------------------------------------ */
/*  5x5 Stop-Loss x Profit-Target Matrix (never trims trades)          */
/* ------------------------------------------------------------------ */

export function computeStopTargetMatrix(
  entries: JournalEntry[],
  stopLevels: (number | null)[] = [null, 300, 450, 600, 800],
  targetLevels: (number | null)[] = [null, 500, 700, 900, 1200],
): StopTargetMatrix {
  let bestDelta = -Infinity;
  let bestStop: number | null = null;
  let bestTarget: number | null = null;

  const rawRows: StopTargetCell[][] = stopLevels.map((stopUsd) =>
    targetLevels.map((targetUsd) => {
      const res = whatIfReplay(entries, {
        maxDailyLossUsd: stopUsd,
        dailyProfitCapUsd: targetUsd,
      });
      if (res.deltaUsd > bestDelta) {
        bestDelta = res.deltaUsd;
        bestStop = stopUsd;
        bestTarget = targetUsd;
      }
      return {
        stopUsd,
        targetUsd,
        replayedTotalUsd: res.replayedTotalUsd,
        deltaUsd: res.deltaUsd,
        daysChanged: res.daysChanged,
        isBest: false,
      };
    }),
  );

  let bestCell: StopTargetCell | null = null;
  const rows = rawRows.map((row) =>
    row.map((cell) => {
      const isBest =
        bestDelta > 0 && cell.stopUsd === bestStop && cell.targetUsd === bestTarget;
      const next = { ...cell, isBest };
      if (isBest) bestCell = next;
      return next;
    }),
  );

  return { stopLevels, targetLevels, rows, bestCell };
}

/* ------------------------------------------------------------------ */
/*  Stop-for-the-Day Breakdown (Saved - Missed = Result + Changed Days)*/
/* ------------------------------------------------------------------ */

export function analyzeStopForDay(
  entries: JournalEntry[],
  stopUsd: number | null,
  targetUsd: number | null,
): StopForDayAnalysis {
  const sorted = sortEntriesChronologically(entries);
  const res = whatIfReplay(sorted, {
    maxDailyLossUsd: stopUsd,
    dailyProfitCapUsd: targetUsd,
  });

  const skippedSet = new Set(res.skippedTradeIds);
  const tradesByDay = new Map<string, StopForDayTrade[]>();

  let rawAvoided = 0;
  let rawMissed = 0;

  for (const e of sorted) {
    const skipped = skippedSet.has(e.id);
    if (skipped) {
      if (e.pnl < 0) rawAvoided += -e.pnl;
      else if (e.pnl > 0) rawMissed += e.pnl;
    }

    const list = tradesByDay.get(e.date);
    const item: StopForDayTrade = {
      id: e.id,
      instrument: e.instrument,
      direction: e.direction,
      entryTime: e.entryTime,
      pnl: round2(e.pnl),
      skipped,
    };
    if (list) list.push(item);
    else tradesByDay.set(e.date, [item]);
  }

  const lossesAvoidedUsd = round2(rawAvoided);
  const winnersMissedUsd = round2(rawMissed);
  const resultUsd = round2(lossesAvoidedUsd - winnersMissedUsd);

  const changedDays: StopForDayChangedDay[] = res.dailyComparison
    .filter((d) => d.changed)
    .map((d) => ({
      date: d.date,
      actualPnl: d.actualPnl,
      simulatedPnl: d.simulatedPnl,
      deltaPnl: d.deltaPnl,
      skippedCount: d.skippedTrades,
      totalTrades: d.totalTrades,
      trades: tradesByDay.get(d.date) ?? [],
    }))
    .sort((a, b) => {
      const diff = Math.abs(b.deltaPnl) - Math.abs(a.deltaPnl);
      return diff !== 0 ? diff : b.date.localeCompare(a.date);
    });

  return {
    stopUsd,
    targetUsd,
    lossesAvoidedUsd,
    winnersMissedUsd,
    resultUsd,
    daysChanged: res.daysChanged,
    totalDays: res.actualMetrics.dayCount,
    skippedCount: res.skippedTradeIds.length,
    changedDays,
  };
}

/* ------------------------------------------------------------------ */
/*  Empirical Real-R Risk-Size Simulation (10,000 seeded runs)         */
/* ------------------------------------------------------------------ */

/**
 * Simulate 10,000 seeded evaluation runs per risk level by bootstrap-resampling
 * directly from the trader's real R-multiple outcomes and real trades/day counts,
 * enforcing the firm's target, drawdown type (static/eod/intraday), lock level,
 * and daily loss limit.
 */
export function simulateEmpiricalRiskLadder(
  entries: JournalEntry[],
  firmRules: EmpiricalFirmRules,
  riskLevels: readonly number[] = [150, 200, 250, 350, 500],
  options?: { runs?: number; maxDays?: number; seed?: number },
): EmpiricalRiskLadderResult {
  const runs = Math.max(100, Math.round(options?.runs ?? 10000));
  const maxDays = Math.max(5, Math.round(options?.maxDays ?? 60));
  const seed = options?.seed ?? 42;

  const realRs: number[] = [];
  const countByDay = new Map<string, number>();

  for (const e of entries) {
    countByDay.set(e.date, (countByDay.get(e.date) ?? 0) + 1);
    if (e.rr != null && Number.isFinite(e.rr)) {
      realRs.push(e.rr);
    }
  }

  const tradesPerDaySamples = [...countByDay.values()];
  const avgTradesPerDay =
    tradesPerDaySamples.length > 0
      ? round2(
          tradesPerDaySamples.reduce((s, c) => s + c, 0) / tradesPerDaySamples.length,
        )
      : null;

  const modeLabel =
    firmRules.drawdownMode === "static"
      ? "Static DD"
      : firmRules.drawdownMode === "eod"
        ? "EOD trailing"
        : "Intraday trailing";

  const assumptions: string[] = [
    `${runs.toLocaleString("en-US")} runs`,
    `Real R (n=${realRs.length})`,
    modeLabel,
    `Target $${Math.round(firmRules.targetUsd).toLocaleString("en-US")}`,
    `DD $${Math.round(firmRules.maxDrawdownUsd).toLocaleString("en-US")}`,
  ];
  if (firmRules.dailyLossLimitUsd != null && firmRules.dailyLossLimitUsd > 0) {
    assumptions.push(`DLL $${Math.round(firmRules.dailyLossLimitUsd).toLocaleString("en-US")}`);
  }
  assumptions.push(`${maxDays}d horizon`);

  if (realRs.length === 0 || tradesPerDaySamples.length === 0 || firmRules.targetUsd <= 0 || firmRules.maxDrawdownUsd <= 0) {
    return {
      rungs: [],
      rSampleCount: realRs.length,
      avgTradesPerDay,
      runs,
      maxDays,
      assumptions,
    };
  }

  const rLen = realRs.length;
  const dLen = tradesPerDaySamples.length;
  const maxDdAbs = Math.abs(firmRules.maxDrawdownUsd);
  const hasDll = firmRules.dailyLossLimitUsd != null && firmRules.dailyLossLimitUsd > 0;
  const dllAbs = hasDll ? Math.abs(firmRules.dailyLossLimitUsd!) : 0;
  const lockProfit = firmRules.lockProfitUsd ?? null;
  const lockFloor = lockProfit != null ? lockProfit - maxDdAbs : Infinity;

  const rungs: EmpiricalRiskRung[] = riskLevels.map((riskUsd, rungIdx) => {
    const rng = createSeededRng(seed + rungIdx * 9973);
    let passed = 0;
    let failed = 0;
    const passDays: number[] = [];

    for (let run = 0; run < runs; run++) {
      let equity = 0;
      let peak = 0;
      let floor = -maxDdAbs;
      let outcome: 0 | 1 | -1 = 0; // 0 = unfinished, 1 = pass, -1 = fail

      for (let day = 1; day <= maxDays; day++) {
        const tradesToday = tradesPerDaySamples[Math.floor(rng() * dLen)]!;
        let dayPnl = 0;

        for (let t = 0; t < tradesToday; t++) {
          const r = realRs[Math.floor(rng() * rLen)]!;
          const pnl = r * riskUsd;
          equity += pnl;
          dayPnl += pnl;

          if (firmRules.drawdownMode === "intraday" && equity > peak) {
            peak = equity;
            const nextFloor = peak - maxDdAbs;
            floor = lockProfit != null && peak >= lockProfit ? Math.min(nextFloor, lockFloor) : nextFloor;
          }

          if (equity <= floor) {
            outcome = -1;
            break;
          }
          if (equity >= firmRules.targetUsd) {
            outcome = 1;
            break;
          }
          if (hasDll && dayPnl <= -dllAbs) {
            break; // halt trading for the remainder of the day
          }
        }

        if (outcome === 0 && firmRules.drawdownMode === "eod" && equity > peak) {
          peak = equity;
          const nextFloor = peak - maxDdAbs;
          floor = lockProfit != null && peak >= lockProfit ? Math.min(nextFloor, lockFloor) : nextFloor;
        }

        if (outcome === 1) {
          passed += 1;
          passDays.push(day);
          break;
        }
        if (outcome === -1) {
          failed += 1;
          break;
        }
      }
    }

    passDays.sort((a, b) => a - b);
    const medianDaysToPass =
      passDays.length > 0 ? passDays[Math.floor(passDays.length / 2)]! : null;

    const passPct = Math.round((passed / runs) * 1000) / 10;
    const failPct = Math.round((failed / runs) * 1000) / 10;
    const unfinishedPct = Math.max(0, Math.round((100 - passPct - failPct) * 10) / 10);

    return {
      riskUsd,
      passPct,
      failPct,
      unfinishedPct,
      medianDaysToPass,
    };
  });

  return {
    rungs,
    rSampleCount: realRs.length,
    avgTradesPerDay,
    runs,
    maxDays,
    assumptions,
  };
}

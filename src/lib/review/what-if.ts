import type { EquityPoint, JournalEntry } from "../types";
import { parseClockMinutes, sortEntriesChronologically } from "../stats-behaviour";

/* ------------------------------------------------------------------ */
/*  Counterfactual "What-If" discipline rule replay engine             */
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
  /** When true, clamp the breaching trade itself to the daily loss/profit limit before halting. */
  enforceDailyLimit?: boolean;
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
  keptTradeIds: string[];
  keptEntries: JournalEntry[];
  skippedTradeIds: string[];
  cappedTradeIds: string[];
}

function buildDailyCurve(entries: JournalEntry[], startingEquity: number): EquityPoint[] {
  const byDay = new Map<string, number>();
  for (const e of entries) {
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.pnl);
  }
  const dates = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
  let equity = startingEquity;
  return dates.map((date) => {
    const pnl = byDay.get(date) ?? 0;
    equity += pnl;
    return { date, pnl, equity };
  });
}

/**
 * Replay historical trades under optional daily discipline constraints.
 * Returns both baseline and counterfactual daily equity curves.
 */
export function whatIfReplay(
  entries: JournalEntry[],
  rules: WhatIfRules,
  startingEquity = 0,
): WhatIfResult {
  const sorted = sortEntriesChronologically(entries);
  const kept: JournalEntry[] = [];
  const skippedTradeIds: string[] = [];
  const cappedTradeIds: string[] = [];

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

    let skip = dayHalted;

    if (!skip && rules.maxTradesPerDay != null && rules.maxTradesPerDay > 0 && dayTrades >= rules.maxTradesPerDay) {
      skip = true;
    }

    if (!skip && rules.minWaitAfterLossMinutes != null && rules.minWaitAfterLossMinutes > 0 && lastLossExitMin !== null) {
      const currEntryMin = parseClockMinutes(e.entryTime);
      if (currEntryMin !== null && currEntryMin >= lastLossExitMin && currEntryMin - lastLossExitMin < rules.minWaitAfterLossMinutes) {
        skip = true;
      }
    }

    if (skip) {
      skippedTradeIds.push(e.id);
      continue;
    }

    let effectivePnl = e.pnl;
    let effectiveRr = e.rr;

    if (rules.enforceDailyLimit) {
      const projected = dayPnl + e.pnl;
      if (rules.maxDailyLossUsd != null && rules.maxDailyLossUsd > 0 && projected < -rules.maxDailyLossUsd) {
        effectivePnl = -rules.maxDailyLossUsd - dayPnl;
        effectiveRr = e.rr != null && e.pnl !== 0 ? e.rr * (effectivePnl / e.pnl) : e.rr;
        cappedTradeIds.push(e.id);
      } else if (rules.dailyProfitCapUsd != null && rules.dailyProfitCapUsd > 0 && projected > rules.dailyProfitCapUsd) {
        effectivePnl = rules.dailyProfitCapUsd - dayPnl;
        effectiveRr = e.rr != null && e.pnl !== 0 ? e.rr * (effectivePnl / e.pnl) : e.rr;
        cappedTradeIds.push(e.id);
      }
    }

    kept.push(
      effectivePnl === e.pnl && effectiveRr === e.rr
        ? e
        : { ...e, pnl: effectivePnl, rr: effectiveRr },
    );
    dayTrades += 1;
    dayPnl += effectivePnl;

    if (effectivePnl < 0) {
      consecutiveLosses += 1;
      lastLossExitMin = parseClockMinutes(e.exitTime) ?? parseClockMinutes(e.entryTime);
    } else if (effectivePnl > 0) {
      consecutiveLosses = 0;
    }

    if (rules.maxDailyLossUsd != null && rules.maxDailyLossUsd > 0 && dayPnl <= -rules.maxDailyLossUsd) {
      dayHalted = true;
    }
    if (rules.dailyProfitCapUsd != null && rules.dailyProfitCapUsd > 0 && dayPnl >= rules.dailyProfitCapUsd) {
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

  const baselineTotalUsd = sorted.reduce((s, e) => s + e.pnl, 0);
  const replayedTotalUsd = kept.reduce((s, e) => s + e.pnl, 0);
  const baselineTotalR = sorted.reduce((s, e) => s + (e.rr ?? 0), 0);
  const replayedTotalR = kept.reduce((s, e) => s + (e.rr ?? 0), 0);

  return {
    baseline: buildDailyCurve(sorted, startingEquity),
    replayed: buildDailyCurve(kept, startingEquity),
    baselineTotalUsd,
    replayedTotalUsd,
    deltaUsd: replayedTotalUsd - baselineTotalUsd,
    baselineTotalR,
    replayedTotalR,
    deltaR: replayedTotalR - baselineTotalR,
    keptTradeIds: kept.map((e) => e.id),
    keptEntries: kept,
    skippedTradeIds,
    cappedTradeIds,
  };
}

export interface StopTargetCell {
  stopUsd: number | null;
  targetUsd: number | null;
  replayedTotalUsd: number;
  deltaUsd: number;
  isBest: boolean;
}

export interface StopTargetMatrix {
  stopLevels: (number | null)[];
  targetLevels: (number | null)[];
  rows: StopTargetCell[][];
  bestCell: StopTargetCell | null;
}

/**
 * Compute Ink-style 5x5 Stop-Loss x Profit-Target counterfactual grid.
 * `null` represents "Never" (no cap for that axis).
 */
export function computeStopTargetMatrix(
  entries: JournalEntry[],
  stopLevels: (number | null)[] = [null, 300, 450, 600, 800],
  targetLevels: (number | null)[] = [null, 500, 700, 900, 1200],
  enforceDailyLimit = false,
): StopTargetMatrix {
  let bestDelta = -Infinity;
  let bestStop: number | null = null;
  let bestTarget: number | null = null;

  const rawRows: StopTargetCell[][] = stopLevels.map((stopUsd) =>
    targetLevels.map((targetUsd) => {
      const res = whatIfReplay(entries, {
        maxDailyLossUsd: stopUsd,
        dailyProfitCapUsd: targetUsd,
        enforceDailyLimit,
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
        isBest: false,
      };
    }),
  );

  let bestCell: StopTargetCell | null = null;
  const rows = rawRows.map((row) =>
    row.map((cell) => {
      const isBest = bestDelta > 0 && cell.stopUsd === bestStop && cell.targetUsd === bestTarget;
      const next = { ...cell, isBest };
      if (isBest) bestCell = next;
      return next;
    }),
  );

  return { stopLevels, targetLevels, rows, bestCell };
}

import {
  type DayResult,
  type EquityPoint,
  type JournalEntry,
  type JournalSettings,
  type JournalStats,
} from "./types";
import { computeDrawdown } from "./drawdown";

/* ------------------------------------------------------------------ */
/*  Pure analytics engine — no React, fully testable                   */
/* ------------------------------------------------------------------ */

export function groupByDay(entries: JournalEntry[]): Map<string, DayResult> {
  const map = new Map<string, DayResult>();
  for (const e of entries) {
    const day = map.get(e.date);
    if (day) {
      day.pnl += e.pnl;
      day.trades += 1;
    } else {
      map.set(e.date, { date: e.date, pnl: e.pnl, trades: 1 });
    }
  }
  return map;
}

export function computeStats(entries: JournalEntry[], settings: JournalSettings): JournalStats {
  const byDay = groupByDay(entries);
  const daily = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));

  let totalPnl = 0;
  let winningDays = 0;
  let losingDays = 0;
  let breakEvenDays = 0;
  let bestDay: DayResult | null = null;
  let worstDay: DayResult | null = null;

  for (const d of daily) {
    totalPnl += d.pnl;
    if (d.pnl > 0) winningDays += 1;
    else if (d.pnl < 0) losingDays += 1;
    else breakEvenDays += 1;

    if (!bestDay || d.pnl > bestDay.pnl) bestDay = d;
    if (!worstDay || d.pnl < worstDay.pnl) worstDay = d;
  }

  // R:R average over entries that track it
  const rrEntries = entries.filter((e) => e.rr != null && Number.isFinite(e.rr));
  const avgRR =
    rrEntries.length > 0 ? rrEntries.reduce((s, e) => s + (e.rr as number), 0) / rrEntries.length : null;

  const eff = settings as JournalSettings & {
    effectiveSessionClock?: import("./types").AccountSessionClock;
    effectivePriorPnl?: number | null;
    effectiveInitialFloor?: number | null;
    effectiveLockLevel?: number | null;
    effectivePayouts?: { date: string; amount: number }[];
    effectivePayoutLocksFloor?: boolean;
    effectivePayoutsLowerDrawdownBalance?: boolean;
  };
  const priorPnl = eff.effectivePriorPnl ?? 0;
  const payoutsSum = (eff.effectivePayouts ?? []).reduce((s, p) => s + p.amount, 0);

  // Equity curve from starting equity (+ priorPnl if already trading)
  const equityCurve: EquityPoint[] = [];
  let running = settings.startingEquity + priorPnl;
  for (const d of daily) {
    running += d.pnl;
    equityCurve.push({ date: d.date, pnl: d.pnl, equity: running });
  }

  let peakEquity = settings.startingEquity + priorPnl;
  for (const p of equityCurve) peakEquity = Math.max(peakEquity, p.equity);

  let currentEquity = settings.startingEquity + priorPnl + totalPnl - payoutsSum;
  let drawdown = Math.max(0, peakEquity - currentEquity);
  let drawdownPct = peakEquity > 0 ? drawdown / peakEquity : 0;
  let drawdownBudgetUsed =
    settings.maxDrawdown > 0
      ? Math.min(1, Math.max(0, (peakEquity - currentEquity) / settings.maxDrawdown))
      : 0;
  let drawdownFloor: number | null = null;
  let drawdownCushion: number | null = null;

  // A challenge's drawdown model (static / EOD / live) overrides the default
  // live peak-to-current number so every screen agrees with the challenge card.
  if (settings.drawdownMode) {
    const dd = computeDrawdown({
      startingBalance: settings.startingEquity,
      maxDrawdown: settings.maxDrawdown,
      mode: settings.drawdownMode,
      basis: settings.trailingBasis,
      floor: settings.drawdownFloor ?? null,
      lockLevel: eff.effectiveLockLevel ?? null,
      priorPnl,
      initialFloor: eff.effectiveInitialFloor ?? null,
      sessionClock: eff.effectiveSessionClock ?? "calendar",
      payouts: eff.effectivePayouts,
      payoutLocksFloor: eff.effectivePayoutLocksFloor,
      payoutsLowerDrawdownBalance: eff.effectivePayoutsLowerDrawdownBalance,
      trades: entries,
    });
    currentEquity = dd.currentEquity;
    drawdown = dd.currentDrawdown;
    drawdownPct = dd.drawdownPeak > 0 ? drawdown / dd.drawdownPeak : 0;
    drawdownBudgetUsed = dd.budgetUsed;
    if (settings.maxDrawdown > 0) {
      drawdownFloor = dd.threshold;
      drawdownCushion = dd.cushion;
    }
  }

  const tradingDays = daily.length;
  const decidedDays = winningDays + losingDays;
  const targetRange = settings.targetEquity - settings.startingEquity;

  return {
    tradeCount: entries.length,
    tradingDays,
    totalPnl,

    winningDays,
    losingDays,
    breakEvenDays,
    winRate: decidedDays > 0 ? winningDays / decidedDays : 0,

    avgDayPnl: tradingDays > 0 ? totalPnl / tradingDays : 0,
    bestDay,
    worstDay,
    avgRR,
    rrCoverage: entries.length > 0 ? rrEntries.length / entries.length : 0,

    daily,
    equityCurve,

    currentEquity,
    peakEquity,
    drawdown,
    drawdownPct,
    drawdownBudgetUsed,
    drawdownFloor,
    drawdownCushion,

    remainingToTarget: settings.targetEquity - currentEquity,
    targetProgress: targetRange !== 0 ? clamp01((currentEquity - settings.startingEquity) / targetRange) : 0,
  };
}

export function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** Consecutive most-recent days with a positive result (or negative when flipped). */
export function currentStreak(daily: DayResult[]): number {
  const ordered = [...daily].sort((a, b) => b.date.localeCompare(a.date)); // newest first
  if (ordered.length === 0) return 0;
  const sign = Math.sign(ordered[0].pnl);
  if (sign === 0) return 0;
  let streak = 0;
  for (const d of ordered) {
    if (Math.sign(d.pnl) === sign) streak += 1;
    else break;
  }
  return sign > 0 ? streak : -streak; // negative = losing streak
}

/* ------------------------------ calendar ------------------------------ */

export interface MonthCell {
  key: string | null; // ISO date or null for padding cells
  day: number;
  inMonth?: boolean;
}

/**
 * Fixed 6-row (42-cell) calendar grid so switching between 4-week, 5-week,
 * and 6-week months never causes layout shift.
 */
export function monthGrid(year: number, month0: number, fixedSixRows = true): MonthCell[] {
  const first = new Date(Date.UTC(year, month0, 1, 12, 0, 0));
  const startPad = first.getUTCDay(); // 0 = Sunday
  const daysInMonth = new Date(Date.UTC(year, month0 + 1, 0, 12, 0, 0)).getUTCDate();
  const ym = `${year}-${String(month0 + 1).padStart(2, "0")}`;

  const cells: MonthCell[] = [];
  for (let i = 0; i < startPad; i++) cells.push({ key: null, day: 0, inMonth: false });

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ key: `${ym}-${String(d).padStart(2, "0")}`, day: d, inMonth: true });
  }

  const targetLen = fixedSixRows ? 42 : Math.ceil(cells.length / 7) * 7;
  while (cells.length < targetLen) cells.push({ key: null, day: 0, inMonth: false });
  return cells;
}

export * from "./stats-behaviour";
export * from "./stats-deep";

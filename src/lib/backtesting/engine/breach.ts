/* ------------------------------------------------------------------ */
/*  Shared breach & payout-guard evaluation (pure functions)          */
/*                                                                      */
/*  Single source of truth for prop-firm breach detection on equity    */
/*  (balance + open P&L) and safe payout limits across live ticks,     */
/*  closed trades, payouts, and session page loads.                    */
/* ------------------------------------------------------------------ */

import type { DailyLossMode, TrailingBasis } from '../../types';
import type { AccountType, BacktestStatus, DrawdownMode } from '../types';
import type { BreachInfo } from './account-tracker';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtUsd(value: number): string {
  const abs = Math.abs(value);
  return `$${abs.toLocaleString('en-US', {
    minimumFractionDigits: Math.abs(abs - Math.round(abs)) > 0.001 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export interface BreachEvaluationInput {
  accountType: AccountType;
  balance: number;
  openPnl: number;
  dailyPnl: number;
  drawdownThreshold: number | null;
  drawdownAnchor: number;
  maxDrawdown: number | null;
  drawdownMode: DrawdownMode;
  trailingBasis?: TrailingBasis | null;
  dailyLossLimit: number | null;
  dailyLossMode?: DailyLossMode;
  inactivityDays?: number | null;
  lastActivityTime?: number | null;
  hasOpenPositions?: boolean;
  time: number;
  price?: number | null;
}

export interface BreachEvaluationResult {
  breached: boolean;
  breachInfo: BreachInfo | null;
  softDailyLossHit: boolean;
  equity: number;
}

/**
 * Evaluate all prop-firm breach rules on current account equity (balance + open P&L).
 * Pure and deterministic: run on every tick, closed trade, payout, and page load.
 */
export function evaluateAccountBreach(input: BreachEvaluationInput): BreachEvaluationResult {
  const equity = round2(input.balance + input.openPnl);
  if (input.accountType !== 'prop') {
    return { breached: false, breachInfo: null, softDailyLossHit: false, equity };
  }

  const price = input.price != null && Number.isFinite(input.price) ? input.price : null;

  // 1) Inactivity limit (when flat)
  if (
    !input.hasOpenPositions &&
    input.inactivityDays != null &&
    input.inactivityDays > 0 &&
    input.lastActivityTime != null &&
    input.time > input.lastActivityTime &&
    input.time - input.lastActivityTime >= input.inactivityDays * 86400
  ) {
    const gapDays = Math.floor((input.time - input.lastActivityTime) / 86400);
    return {
      breached: true,
      softDailyLossHit: false,
      equity,
      breachInfo: {
        time: input.time,
        price,
        equity,
        drawdownValue: 0,
        threshold: input.inactivityDays,
        kind: 'inactivity',
        rule: 'Inactivity limit',
        reason: `Inactivity breached (${gapDays}d without a trade / ${input.inactivityDays}d limit)`,
      },
    };
  }

  // 2) Max drawdown / floor breach on equity (balance + open P&L)
  if (input.drawdownThreshold !== null && equity <= input.drawdownThreshold + 1e-9) {
    const dd = round2(Math.max(0, input.drawdownAnchor - equity));
    const modeLabel =
      input.drawdownMode === 'static'
        ? 'static'
        : input.trailingBasis === 'eod'
          ? 'EOD trailing'
          : 'trailing';
    const rule =
      input.drawdownMode === 'static'
        ? 'Max drawdown (static)'
        : input.trailingBasis === 'eod'
          ? 'Max drawdown (EOD trailing)'
          : 'Max drawdown (trailing)';
    return {
      breached: true,
      softDailyLossHit: false,
      equity,
      breachInfo: {
        time: input.time,
        price,
        equity,
        drawdownValue: dd,
        threshold: round2(input.drawdownThreshold),
        kind: 'max_drawdown',
        rule,
        reason: `Max drawdown breached (${fmtUsd(dd)} / ${fmtUsd(input.maxDrawdown ?? 0)} ${modeLabel})`,
      },
    };
  }

  // 3) Daily loss limit on realized + unrealized daily P&L
  const currentDailyPnl = round2(input.dailyPnl + input.openPnl);
  if (input.dailyLossLimit && input.dailyLossLimit > 0 && currentDailyPnl < 0) {
    const lossAbs = Math.abs(currentDailyPnl);
    if (lossAbs >= input.dailyLossLimit - 1e-9) {
      const dllMode: DailyLossMode = input.dailyLossMode ?? 'soft';
      if (dllMode === 'hard') {
        return {
          breached: true,
          softDailyLossHit: false,
          equity,
          breachInfo: {
            time: input.time,
            price,
            equity,
            drawdownValue: round2(lossAbs),
            threshold: round2(-input.dailyLossLimit),
            kind: 'daily_loss',
            rule: 'Daily loss limit',
            reason: `Daily loss limit hit (−${fmtUsd(lossAbs)} / −${fmtUsd(input.dailyLossLimit)})`,
          },
        };
      }
      return {
        breached: false,
        breachInfo: null,
        softDailyLossHit: true,
        equity,
      };
    }
  }

  return { breached: false, breachInfo: null, softDailyLossHit: false, equity };
}

export interface SafePayoutInput {
  balance: number;
  startingBalance: number;
  /** Post-payout drawdown floor (balance after payout must stay strictly above this). */
  floor: number | null;
  breached?: boolean;
  bufferUsd?: number;
  keepBufferOnWithdrawal?: boolean;
  maxPayoutPctOfProfit?: number | null;
  maxPayoutUsd?: number | null;
  /** Optional cycle profit cap (when firm caps % of current cycle profit). */
  cycleProfit?: number | null;
}

/**
 * Compute the maximum gross payout that:
 * 1) Never allows withdrawals on a breached account.
 * 2) Never exceeds realized profit above startingBalance.
 * 3) Never pushes balance to or below the post-payout drawdown floor (strictly balance - gross > floor).
 */
export function computeSafeMaxPayout(input: SafePayoutInput): number {
  if (input.breached) return 0;
  if (!Number.isFinite(input.balance) || !Number.isFinite(input.startingBalance)) return 0;

  const realizedProfit = Math.max(0, round2(input.balance - input.startingBalance));
  if (realizedProfit <= 0) return 0;

  const bufferUsd = Math.max(0, input.bufferUsd ?? 0);
  const poolAboveReserve =
    input.keepBufferOnWithdrawal && bufferUsd > 0
      ? Math.max(0, round2(realizedProfit - bufferUsd))
      : realizedProfit;

  let rawMax = poolAboveReserve;

  if (input.maxPayoutPctOfProfit != null && input.maxPayoutPctOfProfit > 0) {
    const pctBase =
      input.cycleProfit != null && input.cycleProfit >= 0
        ? Math.min(poolAboveReserve, input.cycleProfit)
        : poolAboveReserve;
    rawMax = Math.min(rawMax, pctBase * (input.maxPayoutPctOfProfit / 100));
  }

  if (input.maxPayoutUsd != null && input.maxPayoutUsd > 0) {
    rawMax = Math.min(rawMax, input.maxPayoutUsd);
  }

  // Strictly above floor: balance - gross > floor  ==>  gross <= balance - floor - 0.01
  if (input.floor != null && Number.isFinite(input.floor)) {
    const roomAboveFloor = round2(input.balance - input.floor);
    if (roomAboveFloor <= 0.01) return 0;
    const maxStrictlyAboveFloor = Math.floor((roomAboveFloor - 0.01) * 100 + 1e-9) / 100;
    rawMax = Math.min(rawMax, Math.max(0, maxStrictlyAboveFloor));
  }

  // Never exceed realized profit under any circumstance
  rawMax = Math.min(rawMax, realizedProfit);
  return Math.max(0, Math.floor(rawMax * 100 + 1e-9) / 100);
}

export interface ValidatePayoutInput {
  grossAmount: number;
  balance: number;
  startingBalance: number;
  floor: number | null;
  breached?: boolean;
  minPayoutUsd?: number;
  maxPayoutGross?: number;
}

export function validatePayoutAmount(
  input: ValidatePayoutInput,
): { ok: true; cleanGross: number; balanceAfter: number } | { ok: false; error: string } {
  if (input.breached) {
    return { ok: false, error: 'Account is breached — payouts are disabled.' };
  }
  const cleanGross = round2(input.grossAmount);
  if (!Number.isFinite(cleanGross) || cleanGross <= 0) {
    return { ok: false, error: 'Enter a valid payout amount greater than $0.' };
  }

  const profit = Math.max(0, round2(input.balance - input.startingBalance));
  if (cleanGross > profit + 1e-6) {
    return {
      ok: false,
      error: `Payout ${fmtUsd(cleanGross)} cannot exceed realized profit (${fmtUsd(profit)}).`,
    };
  }

  const balanceAfter = round2(input.balance - cleanGross);
  if (input.floor != null && Number.isFinite(input.floor) && balanceAfter <= input.floor + 1e-9) {
    return {
      ok: false,
      error: `Payout would push balance (${fmtUsd(balanceAfter)}) to or below the ${fmtUsd(input.floor)} floor.`,
    };
  }

  const minUsd = Math.max(0, input.minPayoutUsd ?? 0);
  if (minUsd > 0 && cleanGross < minUsd - 1e-6) {
    return { ok: false, error: `Minimum withdrawal is ${fmtUsd(minUsd)}.` };
  }

  if (input.maxPayoutGross != null && cleanGross > input.maxPayoutGross + 1e-6) {
    return {
      ok: false,
      error: `Requested ${fmtUsd(cleanGross)} exceeds maximum withdrawable ${fmtUsd(input.maxPayoutGross)}.`,
    };
  }

  return { ok: true, cleanGross, balanceAfter };
}

/** Single helper for view-only failed checks across UI, shortcuts, and store. */
export function isSessionFailed(
  status: BacktestStatus | null | undefined,
  accountState?: { breached?: boolean } | null,
): boolean {
  return status === 'failed' || status === 'breached' || Boolean(accountState?.breached);
}

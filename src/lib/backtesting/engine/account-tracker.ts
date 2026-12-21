/* ------------------------------------------------------------------ */
/*  Account tracker — balance, drawdown, breach & challenge evaluation */
/*                                                                      */
/*  Tracks account equity through the backtest. Supports static,       */
/*  intraday-trailing, and EOD-trailing drawdown with floor locking,   */
/*  daily loss limits, min trading days, consistency checks, and pass. */
/* ------------------------------------------------------------------ */

import type {
  AccountSessionClock,
  ConsistencyBasis,
  ConsistencyScope,
  DailyLossMode,
  TrailingBasis,
} from '../../types';
import type { AccountType, DrawdownMode, ConsistencyRule } from '../types';
import type { SimTrade } from './order-engine';

export interface AccountState {
  startingBalance: number;
  balance: number;
  equity: number;
  openPnl: number;
  dailyPnl: number;
  netPnl: number;
  totalTrades: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
  currentDrawdown: number;
  largestWin: number;
  largestLoss: number;
  peakEquity: number;
  /** Prop account fields */
  drawdownThreshold: number | null;
  drawdownRemaining: number | null;
  floorLocked: boolean;
  dailyLossRemaining: number | null;
  dailyLossMode: DailyLossMode;
  dailyLossPaused: boolean;
  dailyLossPausedDate: string | null;
  consistencyPct: number | null;
  consistencyWarning: string | null;
  consistencyViolated?: boolean;
  consistencyMoreProfitNeeded?: number | null;
  tradingDays: number;
  targetProgressPct: number | null;
  breached: boolean;
  breachInfo: BreachInfo | null;
  passed: boolean;
  passInfo: PassInfo | null;
}

export interface BreachInfo {
  time: number;
  equity: number;
  drawdownValue: number;
  kind?: 'max_drawdown' | 'daily_loss';
  reason: string;
}

export interface PassInfo {
  time: number;
  equity: number;
  profit: number;
  tradingDays: number;
  consistencyWarning: string | null;
}

export interface AccountConfig {
  startingBalance: number;
  accountType: AccountType;
  maxDrawdown: number | null;
  drawdownMode: DrawdownMode;
  trailingBasis?: TrailingBasis | null;
  lockLevelDelta?: number | null;
  dailyLossLimit: number | null;
  dailyLossMode?: DailyLossMode;
  profitTarget?: number | null;
  minTradingDays?: number | null;
  consistencyRule: ConsistencyRule | null;
  consistencyScope?: ConsistencyScope | null;
  consistencyBasis?: ConsistencyBasis | null;
  consistencyExactIsOver?: boolean;
  sessionClock?: AccountSessionClock;
  /** When true, user chose "Keep trading (funded simulation)" after passing, so pass won't re-trigger. */
  fundedContinuation?: boolean;
}

function fmtUsd(value: number): string {
  return `$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: Math.abs(value) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export class AccountTracker {
  private _config: AccountConfig;
  private _balance: number;
  private _peakEquity: number;
  private _eodPeak: number;
  private _openPnl = 0;
  private _trades: SimTrade[] = [];
  private _dailyPnl = 0;
  private _currentDate = '';
  private _dailyPnlByDate = new Map<string, number>();
  private _tradingDates = new Set<string>();
  private _breached = false;
  private _breachInfo: BreachInfo | null = null;
  private _dailyLossPaused = false;
  private _dailyLossPausedDate: string | null = null;
  private _passed = false;
  private _passInfo: PassInfo | null = null;
  private _fundedContinuation: boolean;
  private _grossWins = 0;
  private _grossLosses = 0;
  private _largestWin = 0;
  private _largestLoss = 0;

  constructor(config: AccountConfig) {
    this._config = config;
    this._balance = config.startingBalance;
    this._peakEquity = config.startingBalance;
    this._eodPeak = config.startingBalance;
    this._fundedContinuation = Boolean(config.fundedContinuation);
  }

  private getDrawdownAnchor(): number {
    if (this._config.drawdownMode === 'static') return this._config.startingBalance;
    return this._config.trailingBasis === 'eod' ? this._eodPeak : this._peakEquity;
  }

  private computeDrawdownThreshold(): { threshold: number | null; floorLocked: boolean } {
    if (this._config.accountType !== 'prop' || !this._config.maxDrawdown || this._config.maxDrawdown <= 0) {
      return { threshold: null, floorLocked: false };
    }
    const maxDD = this._config.maxDrawdown;
    if (this._config.drawdownMode === 'static') {
      return { threshold: this._config.startingBalance - maxDD, floorLocked: false };
    }
    const anchor = this.getDrawdownAnchor();
    let threshold = anchor - maxDD;
    let floorLocked = false;
    if (this._config.lockLevelDelta != null) {
      const lockLevel = this._config.startingBalance + this._config.lockLevelDelta;
      if (threshold >= lockLevel - 1e-9) {
        threshold = lockLevel;
        floorLocked = true;
      }
    }
    return { threshold, floorLocked };
  }

  private computeConsistency(equity: number): {
    pct: number | null;
    isOver: boolean;
    violated: boolean;
    moreProfitNeeded: number | null;
    warning: string | null;
  } {
    const rule = this._config.consistencyRule;
    if (!rule?.enabled || this._config.accountType !== 'prop' || rule.maxDailyProfitPct <= 0) {
      return { pct: null, isOver: false, violated: false, moreProfitNeeded: null, warning: null };
    }

    const totalProfit = equity - this._config.startingBalance;
    // Include open unrealized P&L on current active day if present
    const dailyTotals = new Map<string, number>(this._dailyPnlByDate);
    if (this._openPnl !== 0) {
      const key = this._currentDate || '__current__';
      dailyTotals.set(key, (dailyTotals.get(key) ?? 0) + this._openPnl);
    }
    const bestDayProfit = Math.max(0, ...dailyTotals.values());
    const limit = rule.maxDailyProfitPct;
    const exactIsOver = Boolean(this._config.consistencyExactIsOver);
    const basis: ConsistencyBasis = this._config.consistencyBasis ?? 'total_profit';
    const scope: ConsistencyScope = this._config.consistencyScope ?? 'pass';
    const target = this._config.profitTarget ?? null;

    if (bestDayProfit <= 0) {
      return { pct: 0, isOver: false, violated: false, moreProfitNeeded: 0, warning: null };
    }

    if (basis !== 'profit_target' && totalProfit <= 0) {
      return { pct: 0, isOver: false, violated: false, moreProfitNeeded: null, warning: null };
    }

    const denominator =
      basis === 'profit_target' && target != null && target > 0
        ? Math.max(target, Math.max(0, totalProfit))
        : totalProfit;

    if (denominator <= 0) {
      return { pct: 0, isOver: false, violated: false, moreProfitNeeded: null, warning: null };
    }

    const pct = (bestDayProfit / denominator) * 100;
    const isOver = exactIsOver ? pct >= limit - 1e-9 : pct > limit + 1e-9;

    let moreProfitNeeded = 0;
    if (isOver) {
      const requiredTotal = bestDayProfit / (limit / 100);
      const rawGap = Math.max(0, requiredTotal - totalProfit);
      moreProfitNeeded = rawGap > 0 ? Math.ceil(rawGap * 100) / 100 : (exactIsOver ? 0.01 : 0);
    }

    const hasTarget = target != null && target > 0;
    const targetReached = hasTarget ? totalProfit >= target : totalProfit > 0;
    const nearTarget = hasTarget ? totalProfit >= target * 0.75 : totalProfit > 0;
    const maxDayAtTarget = hasTarget ? target * (limit / 100) : 0;
    const exceededTargetDayBudget = hasTarget
      ? (exactIsOver ? bestDayProfit >= maxDayAtTarget - 1e-9 : bestDayProfit > maxDayAtTarget + 1e-9)
      : false;

    const violated = isOver && (targetReached || exceededTargetDayBudget || !hasTarget);
    const shouldWarn = isOver && (nearTarget || exceededTargetDayBudget || targetReached);

    let warning: string | null = null;
    if (shouldWarn) {
      const basisLabel = basis === 'profit_target' && !targetReached ? 'target' : 'net profit';
      if (targetReached && scope !== 'payout' && moreProfitNeeded > 0) {
        warning = `Best day is ${pct.toFixed(0)}% of ${basisLabel} (limit ${limit}%) — need ${fmtUsd(moreProfitNeeded)} more profit to pass`;
      } else {
        warning = `Best day is ${pct.toFixed(0)}% of ${basisLabel} (limit ${limit}%)`;
      }
    }

    return {
      pct,
      isOver,
      violated,
      moreProfitNeeded: isOver ? moreProfitNeeded : 0,
      warning,
    };
  }

  /** Sync current NY calendar date so daily P&L resets and EOD trailing high-water mark locks at session rollover. */
  syncDate(dateKey: string): void {
    if (!dateKey) return;
    if (!this._currentDate) {
      this._currentDate = dateKey;
      return;
    }
    if (dateKey !== this._currentDate) {
      // Previous session closed at settled equity (_balance + _openPnl when rolled)
      const prevCloseEquity = this._balance + this._openPnl;
      this._eodPeak = Math.max(this._eodPeak, prevCloseEquity);
      this._currentDate = dateKey;
      this._dailyPnl = 0;
      this._dailyLossPaused = false;
      this._dailyLossPausedDate = null;
    }
  }

  markDayActive(dateKey: string): void {
    if (dateKey) this._tradingDates.add(dateKey);
  }

  enableFundedContinuation(): void {
    this._fundedContinuation = true;
    this._passed = false;
  }

  get state(): AccountState {
    const equity = this._balance + this._openPnl;
    const netPnl = equity - this._config.startingBalance;
    const wins = this._trades.filter((t) => t.netPnl > 0).length;
    const losses = this._trades.filter((t) => t.netPnl <= 0).length;
    const totalTrades = this._trades.length;
    const winRate = totalTrades > 0 ? wins / totalTrades : 0;
    const profitFactor =
      this._grossLosses > 0
        ? this._grossWins / this._grossLosses
        : this._grossWins > 0
          ? Infinity
          : 0;

    const maxDrawdown = this.calculateMaxDrawdown();
    const anchor = this.getDrawdownAnchor();
    const currentDrawdown = Math.max(0, anchor - equity);

    const { threshold, floorLocked } = this.computeDrawdownThreshold();
    let drawdownRemaining: number | null = null;
    let dailyLossRemaining: number | null = null;

    if (this._config.accountType === 'prop') {
      if (threshold !== null) {
        drawdownRemaining = Math.max(0, equity - threshold);
      }
      if (this._config.dailyLossLimit && this._config.dailyLossLimit > 0) {
        const currentDailyPnl = this._dailyPnl + this._openPnl;
        dailyLossRemaining = Math.max(
          0,
          this._config.dailyLossLimit - Math.abs(Math.min(0, currentDailyPnl)),
        );
      }
    }

    const {
      pct: consistencyPct,
      violated: consistencyViolated,
      moreProfitNeeded: consistencyMoreProfitNeeded,
      warning: consistencyWarning,
    } = this.computeConsistency(equity);
    const targetProgressPct =
      this._config.accountType === 'prop' &&
      this._config.profitTarget &&
      this._config.profitTarget > 0
        ? Math.max(0, (netPnl / this._config.profitTarget) * 100)
        : null;

    return {
      startingBalance: this._config.startingBalance,
      balance: this._balance,
      equity,
      openPnl: this._openPnl,
      dailyPnl: this._dailyPnl,
      netPnl,
      totalTrades,
      winCount: wins,
      lossCount: losses,
      winRate,
      profitFactor,
      maxDrawdown,
      currentDrawdown,
      largestWin: this._largestWin,
      largestLoss: this._largestLoss,
      peakEquity: this._peakEquity,
      drawdownThreshold: threshold,
      drawdownRemaining,
      floorLocked,
      dailyLossRemaining,
      dailyLossMode: this._config.dailyLossMode ?? 'soft',
      dailyLossPaused: this._dailyLossPaused,
      dailyLossPausedDate: this._dailyLossPausedDate,
      consistencyPct,
      consistencyWarning,
      consistencyViolated,
      consistencyMoreProfitNeeded,
      tradingDays: this._tradingDates.size,
      targetProgressPct,
      breached: this._breached,
      breachInfo: this._breachInfo,
      passed: this._passed,
      passInfo: this._passInfo,
    };
  }

  /** Record a closed trade. */
  recordTrade(trade: SimTrade, dateKey: string): void {
    this.syncDate(dateKey);
    this._tradingDates.add(dateKey);
    this._trades.push(trade);
    this._balance += trade.netPnl;

    this._dailyPnl += trade.netPnl;
    this._dailyPnlByDate.set(dateKey, (this._dailyPnlByDate.get(dateKey) ?? 0) + trade.netPnl);

    if (trade.netPnl > 0) {
      this._grossWins += trade.grossPnl;
      this._largestWin = Math.max(this._largestWin, trade.netPnl);
    } else {
      this._grossLosses += Math.abs(trade.grossPnl);
      this._largestLoss = Math.min(this._largestLoss, trade.netPnl);
    }

    const equity = this._balance + this._openPnl;
    if (this._config.drawdownMode === 'trailing') {
      this._peakEquity = Math.max(this._peakEquity, equity);
    }

    this.evaluateRules(trade.exitTime ?? trade.entryTime);
  }

  /** Update unrealized P&L from open positions (called on every bar and equity update). */
  setOpenPnl(pnl: number, time: number, dateKey?: string, hasOpenPositions = pnl !== 0): void {
    if (dateKey) {
      this.syncDate(dateKey);
      if (hasOpenPositions) this._tradingDates.add(dateKey);
    }
    this._openPnl = pnl;
    const equity = this._balance + pnl;
    if (this._config.drawdownMode === 'trailing') {
      this._peakEquity = Math.max(this._peakEquity, equity);
    }
    this.evaluateRules(time);
  }

  private evaluateRules(time: number): void {
    if (this._breached) return;
    if (this._config.accountType !== 'prop') return;

    const equity = this._balance + this._openPnl;
    const { threshold } = this.computeDrawdownThreshold();

    // 1) Max drawdown breach
    if (threshold !== null && equity <= threshold) {
      const anchor = this.getDrawdownAnchor();
      const dd = anchor - equity;
      const modeLabel =
        this._config.drawdownMode === 'static'
          ? 'static'
          : this._config.trailingBasis === 'eod'
            ? 'EOD trailing'
            : 'trailing';
      this._breached = true;
      this._breachInfo = {
        time,
        equity,
        drawdownValue: dd,
        kind: 'max_drawdown',
        reason: `Max drawdown breached (${fmtUsd(dd)} / ${fmtUsd(this._config.maxDrawdown ?? 0)} ${modeLabel})`,
      };
      return;
    }

    // 2) Daily loss limit check (realized + unrealized open P&L)
    //    - 'hard': fails/breaches the account permanently
    //    - 'soft': pauses trading for the rest of the current session day
    const currentDailyPnl = this._dailyPnl + this._openPnl;
    if (this._config.dailyLossLimit && this._config.dailyLossLimit > 0 && currentDailyPnl < 0) {
      if (Math.abs(currentDailyPnl) >= this._config.dailyLossLimit) {
        const dllMode: DailyLossMode = this._config.dailyLossMode ?? 'soft';
        if (dllMode === 'hard') {
          this._breached = true;
          this._breachInfo = {
            time,
            equity,
            drawdownValue: Math.abs(currentDailyPnl),
            kind: 'daily_loss',
            reason: `Daily loss limit hit (−${fmtUsd(Math.abs(currentDailyPnl))} / −${fmtUsd(this._config.dailyLossLimit)})`,
          };
          return;
        } else {
          this._dailyLossPaused = true;
          this._dailyLossPausedDate = this._currentDate || null;
        }
      }
    }

    // 3) Profit target reached + minimum trading days met + consistency satisfied -> challenge PASSED
    if (!this._passed && !this._fundedContinuation && this._config.profitTarget && this._config.profitTarget > 0) {
      const netProfit = equity - this._config.startingBalance;
      const minDaysReq = this._config.minTradingDays ?? 0;
      if (netProfit >= this._config.profitTarget && this._tradingDates.size >= minDaysReq) {
        const consistency = this.computeConsistency(equity);
        const scope = this._config.consistencyScope ?? 'pass';
        const consistencyBlocksPass = scope !== 'payout' && consistency.isOver;
        if (!consistencyBlocksPass) {
          this._passed = true;
          this._passInfo = {
            time,
            equity,
            profit: netProfit,
            tradingDays: this._tradingDates.size,
            consistencyWarning: consistency.warning,
          };
        }
      }
    }
  }

  private calculateMaxDrawdown(): number {
    let peak = this._config.startingBalance;
    let maxDD = 0;
    let running = this._config.startingBalance;
    for (const trade of this._trades) {
      running += trade.netPnl;
      peak = Math.max(peak, running);
      maxDD = Math.max(maxDD, peak - running);
    }
    return maxDD;
  }

  reset(): void {
    this._balance = this._config.startingBalance;
    this._peakEquity = this._config.startingBalance;
    this._eodPeak = this._config.startingBalance;
    this._openPnl = 0;
    this._trades = [];
    this._dailyPnl = 0;
    this._currentDate = '';
    this._dailyPnlByDate.clear();
    this._tradingDates.clear();
    this._breached = false;
    this._breachInfo = null;
    this._dailyLossPaused = false;
    this._dailyLossPausedDate = null;
    this._passed = false;
    this._passInfo = null;
    this._fundedContinuation = false;
    this._grossWins = 0;
    this._grossLosses = 0;
    this._largestWin = 0;
    this._largestLoss = 0;
  }
}

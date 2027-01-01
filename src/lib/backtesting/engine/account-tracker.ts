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
import { resolveEffectiveSplitPct } from '../../prop-payout-policies';
import type {
  AccountType,
  BacktestPayout,
  ConsistencyRule,
  DrawdownMode,
  PropPayoutPolicy,
  PropStage,
} from '../types';
import type { SimTrade } from './order-engine';
import {
  computeSafeMaxPayout,
  evaluateAccountBreach,
  validatePayoutAmount,
} from './breach';

export interface PayoutRuleCheck {
  id: string;
  label: string;
  passed: boolean;
  required: string;
  current: string;
}

export interface PayoutEligibility {
  eligible: boolean;
  policy: PropPayoutPolicy | null;
  profitSplitPct: number;
  fundedProfit: number;
  cycleProfit: number;
  bufferUsd: number;
  bufferRemainingUsd: number;
  qualifyingDaysMet: number;
  qualifyingDaysRequired: number;
  consistencyPct: number | null;
  consistencyLimitPct: number | null;
  waitDaysElapsed: number;
  waitDaysRequired: number;
  minPayoutUsd: number;
  withdrawableGrossMax: number;
  estimatedNetAtMax: number;
  estimatedFirmShareAtMax: number;
  blockingReasons: string[];
  checks: PayoutRuleCheck[];
}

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
  stage: PropStage;
  payouts: BacktestPayout[];
  totalWithdrawnGross: number;
  totalWithdrawnNet: number;
  totalFirmSplitPaid: number;
  payoutEligibility: PayoutEligibility | null;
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
  price?: number | null;
  equity: number;
  drawdownValue: number;
  threshold?: number | null;
  kind?: 'max_drawdown' | 'daily_loss' | 'inactivity';
  rule?: string;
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
  payoutLocksFloor?: boolean;
  payoutsLowerDrawdownBalance?: boolean;
  dailyLossLimit: number | null;
  dailyLossMode?: DailyLossMode;
  profitTarget?: number | null;
  minTradingDays?: number | null;
  consistencyRule: ConsistencyRule | null;
  consistencyScope?: ConsistencyScope | null;
  consistencyBasis?: ConsistencyBasis | null;
  consistencyExactIsOver?: boolean;
  sessionClock?: AccountSessionClock;
  /** Maximum calendar days allowed without a trade before inactivity breach. */
  inactivityDays?: number | null;
  /** Current prop stage ('evaluation' or 'funded'). */
  stage?: PropStage;
  /** Official payout rules applied once in funded stage. */
  payoutPolicy?: PropPayoutPolicy | null;
  /** When true, user promoted / continued into funded stage, so pass won't re-trigger. */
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
  private _stage: PropStage;
  private _payouts: BacktestPayout[] = [];
  private _totalWithdrawnGross = 0;
  private _totalWithdrawnNet = 0;
  private _totalFirmSplitPaid = 0;
  private _cycleDailyPnlByDate = new Map<string, number>();
  private _cycleTradingDates = new Set<string>();
  private _firstFundedTradeTime: number | null = null;
  private _lastPayoutTime: number | null = null;
  private _lastActivityTime: number | null = null;
  private _lastKnownTime = 0;
  private _floorForcedLocked = false;
  private _hasOpenPositions = false;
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
    this._stage = config.stage ?? (config.fundedContinuation ? 'funded' : 'evaluation');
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
    if (this._floorForcedLocked) {
      const delta = this._config.payoutPolicy?.lockLevelDeltaUsd ?? this._config.lockLevelDelta ?? 0;
      return { threshold: this._config.startingBalance + delta, floorLocked: true };
    }
    const anchor = this.getDrawdownAnchor();
    let threshold = anchor - maxDD;
    let floorLocked = false;
    if (this._config.lockLevelDelta != null && !this._config.payoutLocksFloor) {
      const lockLevel = this._config.startingBalance + this._config.lockLevelDelta;
      if (threshold >= lockLevel - 1e-9) {
        threshold = lockLevel;
        floorLocked = true;
      }
    } else if (this._config.lockLevelDelta != null && this._config.payoutLocksFloor) {
      // Natural lockLevelDelta still caps upward trailing until payout triggers lock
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

    const basis: ConsistencyBasis = this._config.consistencyBasis ?? 'total_profit';
    const scope: ConsistencyScope = this._config.consistencyScope ?? 'pass';
    const useCycle = this._stage === 'funded' && basis === 'since_last_payout';

    const dailyMap = useCycle ? this._cycleDailyPnlByDate : this._dailyPnlByDate;
    const baseProfit = useCycle
      ? [...this._cycleDailyPnlByDate.values()].reduce((sum, v) => sum + v, 0) + this._openPnl
      : equity - this._config.startingBalance;

    const totalProfit = baseProfit;
    // Include open unrealized P&L on current active day if present
    const dailyTotals = new Map<string, number>(dailyMap);
    if (this._openPnl !== 0) {
      const key = this._currentDate || '__current__';
      dailyTotals.set(key, (dailyTotals.get(key) ?? 0) + this._openPnl);
    }
    const bestDayProfit = Math.max(0, ...dailyTotals.values());
    const limit = rule.maxDailyProfitPct;
    const exactIsOver = Boolean(this._config.consistencyExactIsOver);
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
    if (dateKey) {
      this._tradingDates.add(dateKey);
      this._cycleTradingDates.add(dateKey);
    }
  }

  enableFundedContinuation(): void {
    this._fundedContinuation = true;
    this._stage = 'funded';
    this._passed = false;
  }

  /** Restore saved high-water peaks (for legacy session recovery) and re-evaluate pass/breach rules. */
  hydratePeaksAndReevaluate(peakEquity: number, eodPeak: number, time: number): void {
    if (Number.isFinite(peakEquity) && peakEquity > this._peakEquity) {
      this._peakEquity = peakEquity;
    }
    if (Number.isFinite(eodPeak) && eodPeak > this._eodPeak) {
      this._eodPeak = eodPeak;
    }
    if (time > 0) {
      this._lastKnownTime = Math.max(this._lastKnownTime, time);
    }
    this.evaluateRules(time || this._lastKnownTime);
  }

  /** Restore a persisted breach record verbatim so time, price, and rule survive reload. */
  restoreBreach(info: BreachInfo): void {
    this._breached = true;
    this._breachInfo = { ...info };
  }

  /**
   * Apply a simulated payout request deduction directly to account balance
   * and immediately run the shared breach check on resulting equity.
   */
  applyExternalPayoutDeduction(
    grossAmount: number,
    time: number,
    netPayout?: number,
    firmShare?: number,
    locksFloor = false,
  ): void {
    const cleanGross = Math.round(Math.max(0, grossAmount) * 100) / 100;
    if (cleanGross <= 0) return;
    this._balance = Math.round((this._balance - cleanGross) * 100) / 100;
    this._totalWithdrawnGross = Math.round((this._totalWithdrawnGross + cleanGross) * 100) / 100;
    if (netPayout != null && Number.isFinite(netPayout)) {
      this._totalWithdrawnNet = Math.round((this._totalWithdrawnNet + netPayout) * 100) / 100;
    }
    if (firmShare != null && Number.isFinite(firmShare)) {
      this._totalFirmSplitPaid = Math.round((this._totalFirmSplitPaid + firmShare) * 100) / 100;
    }
    if (locksFloor || this._config.payoutPolicy?.payoutLocksFloor || this._config.payoutLocksFloor) {
      this._floorForcedLocked = true;
    }
    if (time > 0) {
      this._lastKnownTime = Math.max(this._lastKnownTime, time);
      this._lastPayoutTime = Math.max(this._lastPayoutTime ?? 0, time);
    }
    this.evaluateRules(time || this._lastKnownTime, null);
  }

  /** Re-run the shared breach check at the given timestamp/price (e.g. page load or payout sync). */
  checkBreach(time?: number, price?: number | null): BreachInfo | null {
    const effectiveTime = time && time > 0 ? time : this._lastKnownTime;
    this.evaluateRules(effectiveTime, price);
    return this._breachInfo;
  }

  /** Update the evaluation consistency rule in place and re-evaluate pass eligibility cleanly. */
  updateConsistencyRule(rule: ConsistencyRule | null, time?: number): void {
    this._config = {
      ...this._config,
      consistencyRule: rule,
    };
    if (!this._breached && !this._fundedContinuation && this._stage !== 'funded') {
      this._passed = false;
      this._passInfo = null;
      this.evaluateRules(time && time > 0 ? time : this._lastKnownTime);
    }
  }

  /**
   * Officially promote a passed evaluation into a Funded account stage:
   * resets funded balance to startingBalance ($0 net profit), switches to
   * funded rules + payoutPolicy, and starts fresh payout/buffer/cycle tracking.
   */
  promoteToFunded(fundedConfig?: Partial<AccountConfig>, promotedAt?: number): void {
    if (fundedConfig) {
      this._config = {
        ...this._config,
        ...fundedConfig,
        profitTarget: null,
        stage: 'funded',
        fundedContinuation: true,
      };
    } else {
      this._config = {
        ...this._config,
        profitTarget: null,
        stage: 'funded',
        fundedContinuation: true,
      };
    }
    this._stage = 'funded';
    this._fundedContinuation = true;
    this._balance = this._config.startingBalance;
    this._peakEquity = this._config.startingBalance;
    this._eodPeak = this._config.startingBalance;
    this._openPnl = 0;
    this._trades = [];
    this._dailyPnl = 0;
    this._currentDate = '';
    this._dailyPnlByDate.clear();
    this._tradingDates.clear();
    this._cycleDailyPnlByDate.clear();
    this._cycleTradingDates.clear();
    this._breached = false;
    this._breachInfo = null;
    this._dailyLossPaused = false;
    this._dailyLossPausedDate = null;
    this._passed = false;
    this._passInfo = null;
    this._payouts = [];
    this._totalWithdrawnGross = 0;
    this._totalWithdrawnNet = 0;
    this._totalFirmSplitPaid = 0;
    this._firstFundedTradeTime = null;
    this._lastPayoutTime = null;
    this._lastActivityTime = null;
    if (promotedAt && promotedAt > 0) this._lastKnownTime = Math.max(this._lastKnownTime, promotedAt);
    this._floorForcedLocked = false;
    this._grossWins = 0;
    this._grossLosses = 0;
    this._largestWin = 0;
    this._largestLoss = 0;
  }

  /**
   * Evaluate every mandatory payout rule for the current funded account state.
   * Returns null when not in funded prop mode or no payout policy exists.
   */
  evaluatePayoutEligibility(nowSec?: number, hasOpenPositions?: boolean): PayoutEligibility | null {
    if (this._config.accountType !== 'prop' || this._stage !== 'funded') return null;
    const policy = this._config.payoutPolicy;
    if (!policy) return null;

    const effectiveNow = nowSec && nowSec > 0 ? nowSec : this._lastKnownTime;
    const openPos = hasOpenPositions ?? (this._hasOpenPositions || this._openPnl !== 0);
    const equity = this._balance + this._openPnl;
    const fundedRealizedProfit = this._balance - this._config.startingBalance;
    const cycleProfit = [...this._cycleDailyPnlByDate.values()].reduce((s, v) => s + v, 0);
    const totalCycleProfitWithOpen = cycleProfit + this._openPnl;

    // 1. Qualifying days in current cycle
    const qualifyingDaysRequired = policy.minQualifyingDays ?? 0;
    const minDayUsd = policy.minDayProfitUsd ?? 0;
    let qualifyingDaysMet = 0;
    if (minDayUsd > 0) {
      for (const dayPnl of this._cycleDailyPnlByDate.values()) {
        if (dayPnl >= minDayUsd - 1e-6) qualifyingDaysMet += 1;
      }
    } else {
      qualifyingDaysMet = this._cycleTradingDates.size;
    }

    // 2. Buffer / safety net check
    const bufferUsd = Math.max(0, policy.bufferUsd ?? 0);
    const bufferRemainingUsd = Math.max(0, bufferUsd - Math.max(0, fundedRealizedProfit));
    const bufferCleared = bufferUsd <= 0 || fundedRealizedProfit >= bufferUsd - 1e-6;

    // 3. Payout consistency check
    const consistencyLimitPct =
      policy.payoutConsistencyPct != null && policy.payoutConsistencyPct > 0
        ? policy.payoutConsistencyPct
        : null;
    let consistencyPct: number | null = null;
    let consistencyOk = true;
    if (consistencyLimitPct !== null) {
      const basis = this._config.consistencyBasis ?? 'since_last_payout';
      const sourceMap = basis === 'total_profit' ? this._dailyPnlByDate : this._cycleDailyPnlByDate;
      const denom = basis === 'total_profit' ? fundedRealizedProfit : cycleProfit;
      const bestDay = Math.max(0, ...sourceMap.values());
      if (bestDay <= 0) {
        consistencyPct = 0;
        consistencyOk = true;
      } else if (denom <= 0) {
        consistencyPct = 100;
        consistencyOk = false;
      } else {
        consistencyPct = (bestDay / denom) * 100;
        consistencyOk = policy.payoutConsistencyExactIsOver
          ? consistencyPct < consistencyLimitPct - 1e-6
          : consistencyPct <= consistencyLimitPct + 1e-6;
      }
    }

    // 4. Waiting / cadence check
    const waitDaysRequired = Math.max(0, policy.minCalendarDaysBetweenPayouts ?? 0);
    const waitAnchor = this._lastPayoutTime ?? this._firstFundedTradeTime;
    const waitDaysElapsed =
      waitAnchor != null && effectiveNow >= waitAnchor
        ? Math.floor((effectiveNow - waitAnchor) / 86400)
        : 0;
    const waitExactDays =
      waitAnchor != null && effectiveNow >= waitAnchor
        ? (effectiveNow - waitAnchor) / 86400
        : 0;
    const waitOk = waitDaysRequired <= 0 || (waitAnchor != null && waitExactDays >= waitDaysRequired - 1e-6);

    // 5. Available profit & max caps (shared guard: never > profit, never pushes balance to/below floor)
    const postPayoutFloor = policy.payoutLocksFloor
      ? this._config.startingBalance + (policy.lockLevelDeltaUsd ?? 0)
      : (this.computeDrawdownThreshold().threshold ?? (this._config.maxDrawdown ? this._config.startingBalance - this._config.maxDrawdown : null));

    const withdrawableGrossMax = computeSafeMaxPayout({
      balance: this._balance,
      startingBalance: this._config.startingBalance,
      floor: postPayoutFloor,
      breached: this._breached,
      bufferUsd,
      keepBufferOnWithdrawal: policy.keepBufferOnWithdrawal,
      maxPayoutPctOfProfit: policy.maxPayoutPctOfProfit,
      maxPayoutUsd: policy.maxPayoutUsd,
    });

    const minPayoutUsd = Math.max(0, policy.minPayoutUsd ?? 0);
    const minThresholdOk =
      minPayoutUsd > 0 ? withdrawableGrossMax >= minPayoutUsd - 1e-6 : withdrawableGrossMax > 0;
    const isOnDemandNoCycle =
      qualifyingDaysRequired === 0 && waitDaysRequired === 0 && consistencyLimitPct === null;
    const cyclePositiveOk = isOnDemandNoCycle
      ? fundedRealizedProfit > 0
      : cycleProfit > 0 && fundedRealizedProfit > 0;
    const simCapOk = policy.maxSimPayouts == null || this._payouts.length < policy.maxSimPayouts;
    const splitPct = resolveEffectiveSplitPct(policy, this._totalWithdrawnGross, fundedRealizedProfit);

    const checks: PayoutRuleCheck[] = [
      {
        id: 'account_active',
        label: 'Account active & unbreached',
        passed: !this._breached,
        required: 'Not breached',
        current: this._breached ? 'Breached' : 'Active',
      },
      {
        id: 'flat_positions',
        label: 'All open positions closed',
        passed: !openPos,
        required: 'Flat (0 open)',
        current: openPos ? 'Open position active' : 'Flat',
      },
    ];

    if (bufferUsd > 0) {
      checks.push({
        id: 'buffer',
        label: policy.keepBufferOnWithdrawal ? 'Safety buffer cleared & kept' : 'Profit buffer cleared',
        passed: bufferCleared,
        required: fmtUsd(bufferUsd),
        current: `${fmtUsd(Math.max(0, fundedRealizedProfit))} net`,
      });
    }

    const profitCheckVal = isOnDemandNoCycle ? fundedRealizedProfit : cycleProfit;
    checks.push({
      id: 'cycle_profit',
      label: isOnDemandNoCycle ? 'Positive withdrawable profit' : 'Positive net profit in cycle',
      passed: cyclePositiveOk,
      required: '> $0',
      current: `${profitCheckVal >= 0 ? '+' : '−'}${fmtUsd(Math.abs(profitCheckVal))}`,
    });

    if (qualifyingDaysRequired > 0) {
      const dayRuleLabel =
        minDayUsd > 0
          ? `${qualifyingDaysRequired} qualifying days (≥ ${fmtUsd(minDayUsd)}/day)`
          : `${qualifyingDaysRequired} trading days`;
      checks.push({
        id: 'qualifying_days',
        label: dayRuleLabel,
        passed: qualifyingDaysMet >= qualifyingDaysRequired,
        required: `${qualifyingDaysRequired}d`,
        current: `${qualifyingDaysMet}d`,
      });
    }

    if (consistencyLimitPct !== null) {
      checks.push({
        id: 'payout_consistency',
        label: `Payout consistency (${policy.payoutConsistencyExactIsOver ? '<' : '≤'} ${consistencyLimitPct}%)`,
        passed: consistencyOk,
        required: `${policy.payoutConsistencyExactIsOver ? '<' : '≤'} ${consistencyLimitPct}%`,
        current: consistencyPct != null ? `${consistencyPct.toFixed(1)}%` : '0%',
      });
    }

    if (waitDaysRequired > 0) {
      checks.push({
        id: 'wait_cadence',
        label: `Minimum ${waitDaysRequired}-day payout window`,
        passed: waitOk,
        required: `${waitDaysRequired}d`,
        current: `${waitDaysElapsed}d`,
      });
    }

    if (policy.maxSimPayouts != null) {
      checks.push({
        id: 'max_sim_payouts',
        label: `Max simulated payouts (${policy.maxSimPayouts})`,
        passed: simCapOk,
        required: `< ${policy.maxSimPayouts}`,
        current: `${this._payouts.length} taken`,
      });
    }

    checks.push({
      id: 'min_threshold',
      label: minPayoutUsd > 0 ? `Minimum withdrawal (${fmtUsd(minPayoutUsd)})` : 'Minimum withdrawal (No min)',
      passed: minThresholdOk,
      required: minPayoutUsd > 0 ? fmtUsd(minPayoutUsd) : 'No min',
      current: `${fmtUsd(withdrawableGrossMax)} available`,
    });

    const blockingReasons = checks.filter((c) => !c.passed).map((c) => c.label);
    const eligible = blockingReasons.length === 0;
    const estimatedNetAtMax = Math.round(withdrawableGrossMax * (splitPct / 100) * 100) / 100;
    const estimatedFirmShareAtMax = Math.round((withdrawableGrossMax - estimatedNetAtMax) * 100) / 100;

    return {
      eligible,
      policy,
      profitSplitPct: splitPct,
      fundedProfit: equity - this._config.startingBalance,
      cycleProfit: totalCycleProfitWithOpen,
      bufferUsd,
      bufferRemainingUsd,
      qualifyingDaysMet,
      qualifyingDaysRequired,
      consistencyPct,
      consistencyLimitPct,
      waitDaysElapsed,
      waitDaysRequired,
      minPayoutUsd,
      withdrawableGrossMax,
      estimatedNetAtMax,
      estimatedFirmShareAtMax,
      blockingReasons,
      checks,
    };
  }

  /**
   * Execute a mandatory-validated payout withdrawal from the funded account.
   * Deducts gross amount from funded balance, calculates trader vs firm split,
   * enforces drawdown floor lock when required by firm rules, and starts the next cycle.
   */
  requestPayout(
    grossAmount: number,
    nowSec?: number,
    hasOpenPositions?: boolean,
  ): { ok: true; payout: BacktestPayout } | { ok: false; error: string } {
    const elig = this.evaluatePayoutEligibility(nowSec, hasOpenPositions);
    if (!elig || !elig.policy) {
      return { ok: false, error: 'Account must be promoted to Funded stage before requesting a payout.' };
    }
    if (!elig.eligible) {
      return { ok: false, error: `Payout blocked: ${elig.blockingReasons[0] ?? 'Mandatory requirements not met'}.` };
    }
    const postPayoutFloor = elig.policy.payoutLocksFloor
      ? this._config.startingBalance + (elig.policy.lockLevelDeltaUsd ?? 0)
      : (this.computeDrawdownThreshold().threshold ?? (this._config.maxDrawdown ? this._config.startingBalance - this._config.maxDrawdown : null));

    const validation = validatePayoutAmount({
      grossAmount,
      balance: this._balance,
      startingBalance: this._config.startingBalance,
      floor: postPayoutFloor,
      breached: this._breached,
      minPayoutUsd: elig.minPayoutUsd,
      maxPayoutGross: elig.withdrawableGrossMax,
    });
    if (!validation.ok) {
      return validation;
    }
    const cleanGross = validation.cleanGross;

    const effectiveNow = nowSec && nowSec > 0 ? nowSec : this._lastKnownTime || Math.floor(Date.now() / 1000);
    const balanceBefore = this._balance;
    const netPayout = Math.round(cleanGross * (elig.profitSplitPct / 100) * 100) / 100;
    const firmShare = Math.round((cleanGross - netPayout) * 100) / 100;
    const cycleTradingDays = this._cycleTradingDates.size;
    const cycleProfitBefore = [...this._cycleDailyPnlByDate.values()].reduce((s, v) => s + v, 0);

    this._balance = Math.round((this._balance - cleanGross) * 100) / 100;
    this._totalWithdrawnGross = Math.round((this._totalWithdrawnGross + cleanGross) * 100) / 100;
    this._totalWithdrawnNet = Math.round((this._totalWithdrawnNet + netPayout) * 100) / 100;
    this._totalFirmSplitPaid = Math.round((this._totalFirmSplitPaid + firmShare) * 100) / 100;

    if (elig.policy.payoutLocksFloor) {
      this._floorForcedLocked = true;
    }
    this.evaluateRules(effectiveNow, null);

    const { threshold, floorLocked } = this.computeDrawdownThreshold();
    const payout: BacktestPayout = {
      id: `po_${effectiveNow}_${this._payouts.length + 1}`,
      requestedAt: effectiveNow,
      createdAt: Date.now(),
      grossAmount: cleanGross,
      profitSplitPct: elig.profitSplitPct,
      netPayout,
      firmShare,
      balanceBefore,
      balanceAfter: this._balance,
      drawdownFloorAfter: threshold,
      floorLockedAfter: floorLocked,
      cycleTradingDays,
      cycleProfitBefore,
    };

    this._payouts.push(payout);
    this._lastPayoutTime = effectiveNow;
    this._cycleDailyPnlByDate.clear();
    this._cycleTradingDates.clear();

    return { ok: true, payout };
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
      stage: this._stage,
      payouts: this._payouts,
      totalWithdrawnGross: this._totalWithdrawnGross,
      totalWithdrawnNet: this._totalWithdrawnNet,
      totalFirmSplitPaid: this._totalFirmSplitPaid,
      payoutEligibility: this.evaluatePayoutEligibility(),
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

  /** Record a closed trade. Pass `remainingOpenPnl` after closing so the closed trade's unrealized P&L is never double-counted. */
  recordTrade(trade: SimTrade, dateKey: string, remainingOpenPnl?: number): void {
    const tradeTime = trade.exitTime ?? trade.entryTime;
    const tradePrice = trade.exitPrice || trade.entryPrice || null;
    if (remainingOpenPnl !== undefined) {
      this._openPnl = remainingOpenPnl;
      this._hasOpenPositions = remainingOpenPnl !== 0;
    }
    const inactivityLimit = this._config.inactivityDays ?? this._config.payoutPolicy?.inactivityDays ?? null;
    if (
      !this._breached &&
      this._config.accountType === 'prop' &&
      inactivityLimit != null &&
      inactivityLimit > 0 &&
      this._lastActivityTime != null &&
      tradeTime > this._lastActivityTime
    ) {
      const inactivityCheck = evaluateAccountBreach({
        accountType: this._config.accountType,
        balance: this._balance,
        openPnl: this._openPnl,
        dailyPnl: this._dailyPnl,
        drawdownThreshold: null,
        drawdownAnchor: this.getDrawdownAnchor(),
        maxDrawdown: this._config.maxDrawdown,
        drawdownMode: this._config.drawdownMode,
        trailingBasis: this._config.trailingBasis,
        dailyLossLimit: null,
        inactivityDays: inactivityLimit,
        lastActivityTime: this._lastActivityTime,
        hasOpenPositions: false,
        time: tradeTime,
        price: tradePrice,
      });
      if (inactivityCheck.breached && inactivityCheck.breachInfo) {
        this._breached = true;
        this._breachInfo = inactivityCheck.breachInfo;
      }
    }
    if (tradeTime > 0) {
      this._lastKnownTime = Math.max(this._lastKnownTime, tradeTime);
      this._lastActivityTime = tradeTime;
      if (this._stage === 'funded' && this._firstFundedTradeTime == null) {
        this._firstFundedTradeTime = trade.entryTime > 0 ? trade.entryTime : tradeTime;
      }
    }
    this.syncDate(dateKey);
    this._tradingDates.add(dateKey);
    this._cycleTradingDates.add(dateKey);
    this._trades.push(trade);
    this._balance = Math.round((this._balance + trade.netPnl) * 100) / 100;

    this._dailyPnl = Math.round((this._dailyPnl + trade.netPnl) * 100) / 100;
    this._dailyPnlByDate.set(dateKey, (this._dailyPnlByDate.get(dateKey) ?? 0) + trade.netPnl);
    this._cycleDailyPnlByDate.set(
      dateKey,
      (this._cycleDailyPnlByDate.get(dateKey) ?? 0) + trade.netPnl,
    );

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

    this.evaluateRules(tradeTime, tradePrice);
  }

  /** Update unrealized P&L from open positions (called on every live tick, bar, and equity update). */
  setOpenPnl(
    pnl: number,
    time: number,
    dateKey?: string,
    hasOpenPositions = pnl !== 0,
    price?: number | null,
  ): void {
    if (time > 0) {
      this._lastKnownTime = Math.max(this._lastKnownTime, time);
    }
    this._hasOpenPositions = hasOpenPositions;
    if (dateKey) {
      this.syncDate(dateKey);
      if (hasOpenPositions) {
        this._tradingDates.add(dateKey);
        this._cycleTradingDates.add(dateKey);
      }
    }
    this._openPnl = pnl;
    const equity = this._balance + pnl;
    if (this._config.drawdownMode === 'trailing') {
      this._peakEquity = Math.max(this._peakEquity, equity);
    }
    this.evaluateRules(time, price);
    if (time > 0 && hasOpenPositions) {
      this._lastActivityTime = time;
      if (this._stage === 'funded' && this._firstFundedTradeTime == null) {
        this._firstFundedTradeTime = time;
      }
    }
  }

  private evaluateRules(time: number, price?: number | null): void {
    if (this._breached) return;
    if (this._config.accountType !== 'prop') return;

    const { threshold } = this.computeDrawdownThreshold();
    const inactivityLimit = this._config.inactivityDays ?? this._config.payoutPolicy?.inactivityDays ?? null;
    const check = evaluateAccountBreach({
      accountType: this._config.accountType,
      balance: this._balance,
      openPnl: this._openPnl,
      dailyPnl: this._dailyPnl,
      drawdownThreshold: threshold,
      drawdownAnchor: this.getDrawdownAnchor(),
      maxDrawdown: this._config.maxDrawdown,
      drawdownMode: this._config.drawdownMode,
      trailingBasis: this._config.trailingBasis,
      dailyLossLimit: this._config.dailyLossLimit,
      dailyLossMode: this._config.dailyLossMode,
      inactivityDays: inactivityLimit,
      lastActivityTime: this._lastActivityTime,
      hasOpenPositions: this._hasOpenPositions,
      time,
      price,
    });

    if (check.breached && check.breachInfo) {
      this._breached = true;
      this._breachInfo = check.breachInfo;
      return;
    }

    if (check.softDailyLossHit) {
      this._dailyLossPaused = true;
      this._dailyLossPausedDate = this._currentDate || null;
    }

    const equity = check.equity;

    // Profit target reached + minimum trading days met + consistency satisfied -> challenge PASSED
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
    this._hasOpenPositions = false;
    this._trades = [];
    this._dailyPnl = 0;
    this._currentDate = '';
    this._dailyPnlByDate.clear();
    this._tradingDates.clear();
    this._cycleDailyPnlByDate.clear();
    this._cycleTradingDates.clear();
    this._breached = false;
    this._breachInfo = null;
    this._dailyLossPaused = false;
    this._dailyLossPausedDate = null;
    this._passed = false;
    this._passInfo = null;
    this._fundedContinuation = Boolean(this._config.fundedContinuation);
    this._stage = this._config.stage ?? (this._fundedContinuation ? 'funded' : 'evaluation');
    this._payouts = [];
    this._totalWithdrawnGross = 0;
    this._totalWithdrawnNet = 0;
    this._totalFirmSplitPaid = 0;
    this._firstFundedTradeTime = null;
    this._lastPayoutTime = null;
    this._lastActivityTime = null;
    this._lastKnownTime = 0;
    this._floorForcedLocked = false;
    this._grossWins = 0;
    this._grossLosses = 0;
    this._largestWin = 0;
    this._largestLoss = 0;
  }
}

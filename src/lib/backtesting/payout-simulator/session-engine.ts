import type { SimTrade } from "@/lib/backtesting/engine/order-engine";
import { computeSafeMaxPayout } from "@/lib/backtesting/engine/breach";
import type {
  FirmMethodDef,
  PayoutCheckItem,
  PayoutMathPreview,
  ResolvedFirmPlanRules,
  SessionEligibility,
  SessionTradeMetrics,
} from "./types";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function fmtUsd(n: number): string {
  const abs = Math.abs(n);
  const hasCents = Math.abs(abs - Math.round(abs)) > 0.001;
  const sign = n < 0 ? "−" : "";
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

function tradeDayKey(epochSec: number): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(epochSec * 1000));
  } catch {
    return new Date(epochSec * 1000).toISOString().slice(0, 10);
  }
}

/**
 * Derive all payout metrics strictly from the session's own closed trades.
 * Zero invented balances, days, or consistency numbers.
 */
export function computeSessionTradeMetrics(params: {
  trades: SimTrade[];
  startingBalance: number;
  currentBalance: number;
  currentEquity: number;
  currentMllFloor: number;
  floorLocked: boolean;
  minDayProfitUsd: number;
  withdrawnGrossSoFar: number;
}): SessionTradeMetrics {
  const {
    trades,
    startingBalance,
    currentBalance,
    currentEquity,
    currentMllFloor,
    floorLocked,
    minDayProfitUsd,
    withdrawnGrossSoFar,
  } = params;

  const dailyPnlByDate: Record<string, number> = {};
  let sumLoss = 0;
  let lossCount = 0;

  for (const t of trades) {
    const ts = t.exitTime ?? t.entryTime;
    const key = tradeDayKey(ts);
    dailyPnlByDate[key] = round2((dailyPnlByDate[key] ?? 0) + t.netPnl);
    if (t.netPnl < 0) {
      sumLoss += Math.abs(t.netPnl);
      lossCount++;
    }
  }

  const dayValues = Object.values(dailyPnlByDate);
  const tradingDays = dayValues.length;
  const qualifyingDays = dayValues.filter((d) =>
    minDayProfitUsd > 0 ? d >= minDayProfitUsd : d > 0,
  ).length;
  const bestSingleDayProfit = dayValues.length > 0 ? round2(Math.max(0, ...dayValues)) : 0;
  const worstSingleDayLoss = dayValues.length > 0 ? round2(Math.min(0, ...dayValues)) : 0;

  // Balance already reflects any real session payouts subtracted; also account for simulated payouts already marked Paid.
  const effectiveBalance = round2(currentBalance - withdrawnGrossSoFar);
  const effectiveEquity = round2(currentEquity - withdrawnGrossSoFar);
  const netProfit = round2(effectiveBalance - startingBalance);
  const cycleProfit = Math.max(0, netProfit);

  const consistencyPct =
    cycleProfit > 0 ? round2((bestSingleDayProfit / cycleProfit) * 100) : null;

  const avgLossUsd = lossCount > 0 ? round2(sumLoss / lossCount) : 0;

  return {
    startingBalance,
    balance: effectiveBalance,
    equity: effectiveEquity,
    netProfit,
    cycleProfit,
    tradingDays,
    qualifyingDays,
    bestSingleDayProfit,
    worstSingleDayLoss,
    consistencyPct,
    currentMllFloor,
    floorLocked,
    dailyPnlByDate,
    tradeCount: trades.length,
    avgLossUsd,
  };
}

export function evaluateSessionEligibility(params: {
  rules: ResolvedFirmPlanRules;
  metrics: SessionTradeMetrics;
  payoutCountCompleted: number;
  selectedMethod?: FirmMethodDef | null;
  breached?: boolean;
}): SessionEligibility {
  const { rules, metrics, payoutCountCompleted, selectedMethod } = params;
  const checks: PayoutCheckItem[] = [];
  const blockingReasons: string[] = [];

  const isBreached = Boolean(params.breached) || metrics.equity <= metrics.currentMllFloor + 1e-9;
  if (isBreached) {
    checks.push({
      id: "account-active",
      label: "Account active & unbreached",
      current: "Failed",
      required: "Active",
      passed: false,
      verified: true,
    });
    blockingReasons.push("Account is breached — payouts are disabled.");
  }

  const bufferBalance = round2(metrics.startingBalance + rules.bufferAboveStart);
  const maxGross = computeSafeMaxPayout({
    balance: metrics.balance,
    startingBalance: metrics.startingBalance,
    floor: rules.mllAfterPayout,
    breached: isBreached,
    bufferUsd: rules.bufferAboveStart,
    keepBufferOnWithdrawal: rules.bufferAboveStart > 0,
    maxPayoutPctOfProfit: rules.maxPayoutPctOfProfit,
    maxPayoutUsd: rules.maxPayoutGross,
    cycleProfit: metrics.cycleProfit,
  });

  const methodMin = selectedMethod
    ? selectedMethod.minUsd ??
      (selectedMethod.minPctOfAccount
        ? round2((metrics.startingBalance * selectedMethod.minPctOfAccount) / 100)
        : rules.minPayoutGross)
    : rules.minPayoutGross;
  const effectiveMin = Math.max(0, methodMin);

  if (rules.bufferAboveStart > 0) {
    const reqBal = round2(bufferBalance + Math.max(effectiveMin, 0));
    const passed = effectiveMin === 0 ? metrics.balance > bufferBalance : metrics.balance >= reqBal;
    checks.push({
      id: "buffer",
      label: "Buffer balance cleared",
      current: fmtUsd(metrics.balance),
      required: effectiveMin > 0 ? `≥ ${fmtUsd(reqBal)}` : `> ${fmtUsd(bufferBalance)}`,
      passed,
      verified: true,
      note: `Keep ${fmtUsd(bufferBalance)} above start.`,
    });
    if (!passed) {
      blockingReasons.push(
        `Balance (${fmtUsd(metrics.balance)}) is below the required buffer (${fmtUsd(bufferBalance)}).`,
      );
    }
  }

  if (rules.minProfitGoal > 0) {
    const passed = metrics.cycleProfit >= rules.minProfitGoal;
    checks.push({
      id: "profit-goal",
      label: "Minimum profit goal",
      current: fmtUsd(metrics.cycleProfit),
      required: `≥ ${fmtUsd(rules.minProfitGoal)}`,
      passed,
      verified: true,
    });
    if (!passed) {
      blockingReasons.push(
        `Need ${fmtUsd(round2(rules.minProfitGoal - metrics.cycleProfit))} more profit to reach the ${fmtUsd(rules.minProfitGoal)} goal.`,
      );
    }
  }

  if (rules.minQualifyingDays > 0) {
    const passed = metrics.qualifyingDays >= rules.minQualifyingDays;
    checks.push({
      id: "qualifying-days",
      label:
        rules.minDayProfitUsd > 0
          ? `Qualifying days (≥ ${fmtUsd(rules.minDayProfitUsd)}/day)`
          : "Profitable trading days",
      current: `${metrics.qualifyingDays}`,
      required: `${rules.minQualifyingDays} days`,
      passed,
      verified: true,
    });
    if (!passed) {
      blockingReasons.push(
        `Need ${rules.minQualifyingDays - metrics.qualifyingDays} more qualifying day(s) (${metrics.qualifyingDays}/${rules.minQualifyingDays}).`,
      );
    }
  }

  if (rules.consistencyPct != null) {
    const hasProfit = metrics.cycleProfit > 0;
    const pct = metrics.consistencyPct;
    const passed =
      hasProfit &&
      pct != null &&
      (rules.consistencyExactIsOver ? pct < rules.consistencyPct : pct <= rules.consistencyPct);
    checks.push({
      id: "consistency",
      label: `Consistency (≤ ${rules.consistencyPct}%)`,
      current: pct != null ? `${pct.toFixed(1)}%` : "—",
      required: `≤ ${rules.consistencyPct}%`,
      passed,
      verified: true,
    });
    if (!passed) {
      blockingReasons.push(
        hasProfit && pct != null
          ? `Best day is ${pct.toFixed(1)}% of profit (must be ≤ ${rules.consistencyPct}%).`
          : `No positive cycle profit yet (consistency limit ${rules.consistencyPct}%).`,
      );
    }
  }

  const withdrawPassed = effectiveMin === 0 ? maxGross > 0 : maxGross >= effectiveMin;
  checks.push({
    id: "withdrawable",
    label: effectiveMin === 0 ? "Withdrawable profit" : "Minimum withdrawable profit",
    current: fmtUsd(maxGross),
    required: effectiveMin === 0 ? "> $0 (no minimum)" : `≥ ${fmtUsd(effectiveMin)}`,
    passed: withdrawPassed,
    verified: true,
  });
  if (!withdrawPassed) {
    blockingReasons.push(
      effectiveMin === 0
        ? "No positive profit available to withdraw yet."
        : `Need at least ${fmtUsd(effectiveMin)} withdrawable profit (currently ${fmtUsd(maxGross)}).`,
    );
  }

  if (rules.maxSimPayouts != null) {
    const passed = payoutCountCompleted < rules.maxSimPayouts;
    checks.push({
      id: "payout-count",
      label: "Sim payout limit before Live",
      current: `${payoutCountCompleted} / ${rules.maxSimPayouts}`,
      required: `< ${rules.maxSimPayouts}`,
      passed,
      verified: true,
    });
    if (!passed) {
      blockingReasons.push(
        `Reached maximum ${rules.maxSimPayouts} simulated payouts before Live account transition.`,
      );
    }
  }

  if (rules.requiresFlatStatus === "unverified") {
    checks.push({
      id: "flat-unverified",
      label: "Flat account requirement",
      current: "unverified",
      required: "unverified",
      passed: true,
      verified: false,
      note: "Not confirmed in official docs; never blocks.",
    });
  }

  if (rules.processingStatus === "unverified") {
    checks.push({
      id: "sla-unverified",
      label: "Processing SLA",
      current: "unverified",
      required: "unverified",
      passed: true,
      verified: false,
      note: "No published SLA; never blocks or denies.",
    });
  }

  return {
    eligible: blockingReasons.length === 0,
    blockingReasons,
    checks,
    withdrawableGrossMin: effectiveMin,
    withdrawableGrossMax: maxGross,
  };
}

export function computePayoutMath(params: {
  rules: ResolvedFirmPlanRules;
  metrics: SessionTradeMetrics;
  grossAmountInput: number;
  usualRiskPerTrade: number;
}): PayoutMathPreview {
  const { rules, metrics, grossAmountInput, usualRiskPerTrade } = params;
  const grossAmount = Math.max(0, round2(Number.isFinite(grossAmountInput) ? grossAmountInput : 0));
  const traderNetUsd = round2(grossAmount * (rules.traderSplitPct / 100));
  const liveFundUsd = round2(grossAmount * (rules.liveFundSplitPct / 100));
  const firmShareUsd = round2(grossAmount - traderNetUsd - liveFundUsd);

  const balanceAfter = round2(metrics.balance - grossAmount);
  const mllAfter = rules.mllAfterPayout;
  const roomLeft = round2(balanceAfter - mllAfter);

  const bufferBalance = round2(metrics.startingBalance + rules.bufferAboveStart);
  const belowBuffer = rules.bufferAboveStart > 0 && balanceAfter < bufferBalance;
  const realizedProfit = Math.max(0, round2(metrics.balance - metrics.startingBalance));
  const wouldBreach = balanceAfter <= mllAfter + 1e-9 || grossAmount > realizedProfit + 1e-6;

  const risk = Math.max(0, usualRiskPerTrade || 0);
  const warnUnderUsualRisk = !wouldBreach && risk > 0 && roomLeft < risk;
  const riskTradesLeft = risk > 0 ? Math.max(0, Math.floor((roomLeft / risk) * 10) / 10) : 0;

  return {
    grossAmount,
    traderNetUsd,
    liveFundUsd,
    firmShareUsd,
    balanceAfter,
    mllAfter,
    roomLeft,
    wouldBreach,
    belowBuffer,
    warnUnderUsualRisk,
    riskTradesLeft,
    safeRisk10Pct: round2(Math.max(0, roomLeft * 0.1)),
    safeRisk20Pct: round2(Math.max(0, roomLeft * 0.2)),
    lockTriggersOnThisPayout: !metrics.floorLocked && mllAfter > metrics.currentMllFloor,
  };
}

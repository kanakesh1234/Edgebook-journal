/* ------------------------------------------------------------------ */
/*  Backtesting Economics: Purchase Cost, Payouts, Spend-to-Gain ROI  */
/*  & Counterfactual Firm Rule Edge Comparison                        */
/* ------------------------------------------------------------------ */

import { AccountTracker } from "./engine/account-tracker";
import type { SimTrade } from "./engine/order-engine";
import type { PersistedSession } from "./persistence";
import { buildBacktestPlans, propMarketForInstruments, propRulesFromPreset } from "./prop-challenge";
import { utcToSessionDateKey } from "./engine/session-manager";
import {
  buildFundedAccountRulesFromEval,
  normalizePlanFamily,
  resolveBasePayoutPolicy,
} from "../prop-payout-policies";
import {
  PROP_FIRMS,
  presetById,
  presetsForFirm,
  type PropPreset,
} from "../prop-presets";

export interface SessionEconomicsRow {
  sessionId: string;
  sessionName: string;
  firmId: string | null;
  firmName: string;
  planName: string;
  sizeLabel: string;
  startingBalance: number;
  status: string;
  stage: "evaluation" | "funded";
  /** Official catalog eval cost (or user override). */
  evalCostUsd: number;
  /** Official catalog activation fee (applied when promoted to funded, or user override). */
  activationCostUsd: number;
  /** Resets count & spend. */
  resetsCount: number;
  resetFeeUnitUsd: number;
  resetSpendUsd: number;
  /** Total out-of-pocket spend on this account run. */
  totalSpentUsd: number;
  /** Whether evalCostUsd came from a catalog price vs fallback estimate/custom override. */
  priceSource: "custom" | "catalog" | "unlisted";
  /** Total trades / net P&L in current active ledger. */
  totalTrades: number;
  netPnlUsd: number;
  payoutCount: number;
  grossPayoutsUsd: number;
  netPayoutsUsd: number;
  firmSplitPaidUsd: number;
  /** Net P&L - spend vs Net Withdrawn - spend. */
  netGainAfterSpendUsd: number;
  /** Net payouts / total spent (e.g. 2.5 => 1 : 2.50, or 150% ROI). Null when totalSpent === 0. */
  spendToGainMultiple: number | null;
  roiPct: number | null;
  updatedAt: number;
}

export interface PortfolioEconomicsSummary {
  rows: SessionEconomicsRow[];
  totalPropAccounts: number;
  totalAttemptsWithResets: number;
  passedEvalCount: number;
  fundedCount: number;
  breachedCount: number;
  inProgressCount: number;
  passRatePct: number;
  totalEvalSpendUsd: number;
  totalActivationSpendUsd: number;
  totalResetSpendUsd: number;
  totalSpentUsd: number;
  totalGrossPayoutsUsd: number;
  totalNetPayoutsUsd: number;
  totalFirmSplitPaidUsd: number;
  netGainAfterSpendUsd: number;
  spendToGainMultiple: number | null;
  roiPct: number | null;
  byFirm: Array<{
    firmId: string;
    firmName: string;
    accounts: number;
    funded: number;
    breached: number;
    spentUsd: number;
    netPayoutsUsd: number;
    netGainUsd: number;
    spendToGainMultiple: number | null;
  }>;
}

/**
 * Resolve purchase cost, activation fee, and reset cost for a prop session,
 * bridging promoted funded presets back to their paired evaluation pricing.
 */
export function resolveSessionPricing(session: PersistedSession): {
  evalCostUsd: number;
  activationCostUsd: number;
  resetFeeUnitUsd: number;
  resetsCount: number;
  priceSource: "custom" | "catalog" | "unlisted";
} {
  const cfg = session.config;
  const pr = cfg.propRules;
  const direct = pr?.presetId ? presetById(pr.presetId) : undefined;
  let evalPreset: PropPreset | undefined =
    direct && (direct.accountKind === "evaluation" || direct.planTrack === "instant")
      ? direct
      : undefined;

  if (!evalPreset && pr?.firmId) {
    const planLower = (pr.planName || "").toLowerCase();
    const family = normalizePlanFamily(pr.planName);
    const sameSize = presetsForFirm(pr.firmId).filter(
      (p) => p.startingBalance === cfg.startingBalance && (p.accountKind === "evaluation" || p.planTrack === "instant"),
    );
    evalPreset =
      sameSize.find((p) => p.planName.toLowerCase() === planLower && p.listPrice != null) ??
      sameSize.find((p) => normalizePlanFamily(p.planName) === family && p.listPrice != null) ??
      sameSize.find((p) => p.listPrice != null) ??
      sameSize[0];
  }

  const isFunded =
    Boolean(session.fundedStage?.promoted) ||
    session.accountState?.stage === "funded";

  const catalogEvalPrice = evalPreset?.listPrice ?? direct?.listPrice ?? null;
  const catalogActivation = evalPreset?.activationFee ?? direct?.activationFee ?? 0;
  const catalogReset = evalPreset?.resetFee ?? direct?.resetFee ?? catalogEvalPrice ?? 0;

  const evalCostUsd =
    cfg.purchaseCostUsd != null && Number.isFinite(cfg.purchaseCostUsd)
      ? Math.max(0, cfg.purchaseCostUsd)
      : catalogEvalPrice ?? 0;

  const activationCostUsd =
    cfg.activationFeeUsd != null && Number.isFinite(cfg.activationFeeUsd)
      ? Math.max(0, cfg.activationFeeUsd)
      : isFunded
        ? Math.max(0, catalogActivation ?? 0)
        : 0;

  const resetsCount = Math.max(0, Math.floor(cfg.resetsCount ?? 0));
  const resetFeeUnitUsd = Math.max(0, catalogReset ?? evalCostUsd);

  const priceSource: "custom" | "catalog" | "unlisted" =
    cfg.purchaseCostUsd != null
      ? "custom"
      : catalogEvalPrice != null
        ? "catalog"
        : "unlisted";

  return {
    evalCostUsd,
    activationCostUsd,
    resetFeeUnitUsd,
    resetsCount,
    priceSource,
  };
}

export function resolveSessionEconomics(session: PersistedSession): SessionEconomicsRow {
  const cfg = session.config;
  const pr = cfg.propRules;
  const acc = session.accountState;
  const pricing = resolveSessionPricing(session);

  const isFunded = Boolean(session.fundedStage?.promoted) || acc?.stage === "funded";
  const stage: "evaluation" | "funded" = isFunded ? "funded" : "evaluation";

  const payouts = session.fundedStage?.payouts ?? acc?.payouts ?? [];
  const grossPayoutsUsd = payouts.reduce((s, p) => s + (p.grossAmount || 0), 0);
  const netPayoutsUsd = payouts.reduce((s, p) => s + (p.netPayout || 0), 0);
  const firmSplitPaidUsd = payouts.reduce((s, p) => s + (p.firmShare || 0), 0);

  const resetSpendUsd = pricing.resetsCount * pricing.resetFeeUnitUsd;
  const totalSpentUsd = pricing.evalCostUsd + pricing.activationCostUsd + resetSpendUsd;
  const netGainAfterSpendUsd = netPayoutsUsd - totalSpentUsd;
  const spendToGainMultiple = totalSpentUsd > 0 ? netPayoutsUsd / totalSpentUsd : null;
  const roiPct = totalSpentUsd > 0 ? ((netPayoutsUsd - totalSpentUsd) / totalSpentUsd) * 100 : null;

  return {
    sessionId: session.id,
    sessionName: cfg.sessionName || "Untitled Session",
    firmId: pr?.firmId ?? null,
    firmName: pr?.firmName || "Custom Prop",
    planName: pr?.planName || "Standard",
    sizeLabel: pr?.sizeLabel || `$${Math.round(cfg.startingBalance / 1000)}K`,
    startingBalance: cfg.startingBalance,
    status: session.status,
    stage,
    evalCostUsd: pricing.evalCostUsd,
    activationCostUsd: pricing.activationCostUsd,
    resetsCount: pricing.resetsCount,
    resetFeeUnitUsd: pricing.resetFeeUnitUsd,
    resetSpendUsd,
    totalSpentUsd,
    priceSource: pricing.priceSource,
    totalTrades: acc?.totalTrades ?? session.trades?.length ?? 0,
    netPnlUsd: acc?.netPnl ?? 0,
    payoutCount: payouts.length,
    grossPayoutsUsd,
    netPayoutsUsd,
    firmSplitPaidUsd,
    netGainAfterSpendUsd,
    spendToGainMultiple,
    roiPct,
    updatedAt: session.updatedAt,
  };
}

export function computePortfolioEconomics(sessions: PersistedSession[]): PortfolioEconomicsSummary {
  const propSessions = sessions.filter((s) => s.config?.accountType === "prop");
  const rows = propSessions.map(resolveSessionEconomics);

  let totalAttemptsWithResets = 0;
  let passedEvalCount = 0;
  let fundedCount = 0;
  let breachedCount = 0;
  let inProgressCount = 0;

  let totalEvalSpendUsd = 0;
  let totalActivationSpendUsd = 0;
  let totalResetSpendUsd = 0;
  let totalGrossPayoutsUsd = 0;
  let totalNetPayoutsUsd = 0;
  let totalFirmSplitPaidUsd = 0;

  const firmAgg = new Map<
    string,
    {
      firmId: string;
      firmName: string;
      accounts: number;
      funded: number;
      breached: number;
      spentUsd: number;
      netPayoutsUsd: number;
    }
  >();

  for (const r of rows) {
    totalAttemptsWithResets += 1 + r.resetsCount;
    totalEvalSpendUsd += r.evalCostUsd;
    totalActivationSpendUsd += r.activationCostUsd;
    totalResetSpendUsd += r.resetSpendUsd;
    totalGrossPayoutsUsd += r.grossPayoutsUsd;
    totalNetPayoutsUsd += r.netPayoutsUsd;
    totalFirmSplitPaidUsd += r.firmSplitPaidUsd;

    const failed = r.status === "failed" || r.status === "breached";
    if (r.stage === "funded") {
      fundedCount += 1;
      passedEvalCount += 1;
    } else if (r.status === "passed") {
      passedEvalCount += 1;
    }
    if (failed) breachedCount += 1;
    else if (r.stage !== "funded" && r.status !== "passed") inProgressCount += 1;

    const fKey = r.firmId || r.firmName;
    const prev = firmAgg.get(fKey) ?? {
      firmId: fKey,
      firmName: r.firmName,
      accounts: 0,
      funded: 0,
      breached: 0,
      spentUsd: 0,
      netPayoutsUsd: 0,
    };
    prev.accounts += 1;
    if (r.stage === "funded") prev.funded += 1;
    if (failed) prev.breached += 1;
    prev.spentUsd += r.totalSpentUsd;
    prev.netPayoutsUsd += r.netPayoutsUsd;
    firmAgg.set(fKey, prev);
  }

  const totalSpentUsd = totalEvalSpendUsd + totalActivationSpendUsd + totalResetSpendUsd;
  const netGainAfterSpendUsd = totalNetPayoutsUsd - totalSpentUsd;
  const spendToGainMultiple = totalSpentUsd > 0 ? totalNetPayoutsUsd / totalSpentUsd : null;
  const roiPct = totalSpentUsd > 0 ? ((totalNetPayoutsUsd - totalSpentUsd) / totalSpentUsd) * 100 : null;
  const passRatePct = rows.length > 0 ? (passedEvalCount / rows.length) * 100 : 0;

  const byFirm = [...firmAgg.values()]
    .map((f) => ({
      ...f,
      netGainUsd: f.netPayoutsUsd - f.spentUsd,
      spendToGainMultiple: f.spentUsd > 0 ? f.netPayoutsUsd / f.spentUsd : null,
    }))
    .sort((a, b) => b.netGainUsd - a.netGainUsd || b.netPayoutsUsd - a.netPayoutsUsd);

  return {
    rows,
    totalPropAccounts: rows.length,
    totalAttemptsWithResets,
    passedEvalCount,
    fundedCount,
    breachedCount,
    inProgressCount,
    passRatePct,
    totalEvalSpendUsd,
    totalActivationSpendUsd,
    totalResetSpendUsd,
    totalSpentUsd,
    totalGrossPayoutsUsd,
    totalNetPayoutsUsd,
    totalFirmSplitPaidUsd,
    netGainAfterSpendUsd,
    spendToGainMultiple,
    roiPct,
    byFirm,
  };
}

/* ------------------ Counterfactual Firm Rule Comparison ------------------ */

export type CounterfactualOutcome = "passed" | "funded_ready" | "consistency_blocked" | "in_progress" | "breached";

export interface FirmComparisonRow {
  firmId: string;
  firmName: string;
  planName: string;
  presetId: string;
  sizeLabel: string;
  startingBalance: number;
  isCurrentFirm: boolean;
  /** Rules summary */
  profitTarget: number | null;
  maxLoss: number;
  drawdownTypeLabel: string;
  evalConsistencyPct: number | null;
  fundedSplitPct: number;
  bufferUsd: number;
  minPayoutUsd: number;
  /** Pricing */
  evalCostUsd: number;
  activationCostUsd: number;
  totalCostUsd: number;
  /** Counterfactual simulation outcome on the session's real trades */
  outcome: CounterfactualOutcome;
  outcomeDetail: string;
  tradesToPass: number | null;
  finalBalance: number;
  netProfitUsd: number;
  /** Estimated net withdrawable USD if funded rules applied to post-pass/instant profit (or actual funded cycle). */
  estimatedWithdrawableNetUsd: number;
  /** Estimated Net Gain - Total Cost (edge benchmark). */
  estimatedEdgeAfterSpendUsd: number;
  estimatedSpendToGain: number | null;
  /** Concrete rule drivers explaining why this firm gave more/less edge vs current firm. */
  edgeReasons: string[];
}

export interface SessionFirmComparison {
  sessionId: string;
  sessionName: string;
  currentFirmId: string | null;
  currentPlanName: string | null;
  tradeCountUsed: number;
  usedFallbackSummaryTrade: boolean;
  currentRow: FirmComparisonRow | null;
  bestEdgeRow: FirmComparisonRow | null;
  rows: FirmComparisonRow[];
}

function buildTradesForComparison(session: PersistedSession): {
  trades: SimTrade[];
  usedFallback: boolean;
} {
  if (session.trades && session.trades.length > 0) {
    return { trades: session.trades, usedFallback: false };
  }
  const acc = session.accountState;
  if (acc && acc.totalTrades > 0 && Math.abs(acc.netPnl) > 0) {
    const t = Math.floor(new Date(session.config.periodStartUtc || Date.now()).getTime() / 1000) + 3600;
    const sym = session.config.instrumentSymbol || session.config.instruments?.[0] || "NQ";
    return {
      trades: [
        {
          id: `legacy_${session.id}`,
          orderId: `legacy_ord_${session.id}`,
          symbol: sym,
          side: acc.netPnl >= 0 ? "buy" : "sell",
          quantity: 1,
          entryPrice: 20000,
          entryTime: t - 600,
          exitPrice: 20000,
          exitTime: t,
          stopLoss: null,
          takeProfit: null,
          grossPnl: acc.netPnl,
          commission: 0,
          fees: 0,
          netPnl: acc.netPnl,
          ticks: 0,
          points: 0,
          durationSeconds: 600,
          mae: 0,
          mfe: acc.netPnl,
        },
      ],
      usedFallback: true,
    };
  }
  return { trades: [], usedFallback: false };
}

function pickRepresentativePlansForFirm(
  firmId: string,
  targetBalance: number,
  marketScope: "futures" | "cfd" | "perps" | "all",
): PropPreset[] {
  const groups = buildBacktestPlans(firmId);
  const picked: PropPreset[] = [];
  for (const g of groups) {
    if (marketScope !== "all" && g.presets[0] && g.presets[0].market !== marketScope) {
      continue;
    }
    const exact = g.presets.find((p) => p.startingBalance === targetBalance);
    if (exact) {
      picked.push(exact);
      continue;
    }
    // Closest size within 2.5x ratio so 25K/50K compares cleanly
    const sorted = [...g.presets].sort(
      (a, b) =>
        Math.abs(a.startingBalance - targetBalance) -
        Math.abs(b.startingBalance - targetBalance),
    );
    const closest = sorted[0];
    if (closest) {
      const ratio =
        Math.max(closest.startingBalance, targetBalance) /
        Math.max(1, Math.min(closest.startingBalance, targetBalance));
      if (ratio <= 2) picked.push(closest);
    }
  }
  return picked;
}

/**
 * Re-simulate a session's real closed trades across compatible prop firms & plans
 * to show where the trader would have passed faster, avoided a rule breach/consistency
 * block, paid less for the eval, or kept higher net payouts (Spend-to-Gain edge).
 */
export function compareSessionAcrossFirms(
  session: PersistedSession,
  opts?: { exactSizeOnly?: boolean },
): SessionFirmComparison {
  const cfg = session.config;
  const pr = cfg.propRules;
  const instruments = cfg.instruments?.length ? cfg.instruments : [cfg.instrumentSymbol];
  const scope = propMarketForInstruments(instruments);
  const targetBalance = cfg.startingBalance || 50000;
  const { trades, usedFallback } = buildTradesForComparison(session);

  const candidates: PropPreset[] = [];
  for (const firm of PROP_FIRMS) {
    if (scope !== "all" && !firm.markets.includes(scope)) continue;
    const plans = pickRepresentativePlansForFirm(firm.id, targetBalance, scope);
    for (const p of plans) {
      if (opts?.exactSizeOnly && p.startingBalance !== targetBalance) continue;
      candidates.push(p);
    }
  }

  const rows: FirmComparisonRow[] = [];

  for (const preset of candidates) {
    const evalRules = propRulesFromPreset(preset);
    const scaleFactor =
      preset.startingBalance !== targetBalance
        ? preset.startingBalance / targetBalance
        : 1;

    const scaledTrades: SimTrade[] =
      scaleFactor === 1
        ? trades
        : trades.map((t) => ({
            ...t,
            grossPnl: t.grossPnl * scaleFactor,
            netPnl: t.netPnl * scaleFactor,
          }));

    const isInstant = preset.accountKind === "funded" || preset.planTrack === "instant";
    const fundedBundle = buildFundedAccountRulesFromEval(
      evalRules,
      preset.startingBalance,
      isInstant ? preset.id : undefined,
    );
    const payoutPolicy =
      evalRules.payoutPolicy ?? fundedBundle.payoutPolicy ?? resolveBasePayoutPolicy({
        presetId: preset.id,
        firmId: preset.firmId,
        planName: preset.planName,
        startingBalance: preset.startingBalance,
        maxDrawdown: preset.maxLoss,
      });

    const evalCostUsd = preset.listPrice ?? 0;
    const activationCostUsd = preset.activationFee ?? 0;
    const totalCostUsd = evalCostUsd + activationCostUsd;

    const tracker = new AccountTracker({
      startingBalance: preset.startingBalance,
      accountType: "prop",
      maxDrawdown: preset.maxLoss,
      drawdownMode: evalRules.drawdownMode,
      trailingBasis: evalRules.trailingBasis,
      lockLevelDelta: evalRules.lockLevelDelta,
      payoutLocksFloor: evalRules.payoutLocksFloor,
      dailyLossLimit: evalRules.dailyLossLimit,
      dailyLossMode: evalRules.dailyLossMode,
      profitTarget: isInstant ? null : preset.profitTarget,
      minTradingDays: preset.minTradingDays,
      consistencyRule: evalRules.consistencyRule ?? null,
      consistencyScope: evalRules.consistencyScope,
      consistencyBasis: evalRules.consistencyBasis,
      consistencyExactIsOver: evalRules.consistencyExactIsOver,
      sessionClock: preset.sessionClock,
      stage: isInstant ? "funded" : "evaluation",
      fundedContinuation: isInstant,
      payoutPolicy,
    });

    let passedAtTrade: number | null = isInstant ? 0 : null;
    for (let i = 0; i < scaledTrades.length; i++) {
      const tr = scaledTrades[i]!;
      const dateKey = utcToSessionDateKey(tr.exitTime ?? tr.entryTime, preset.sessionClock);
      tracker.recordTrade(tr, dateKey);
      if (tracker.state.breached) break;
      if (!isInstant && passedAtTrade === null && tracker.state.passed) {
        passedAtTrade = i + 1;
        break;
      }
    }

    const st = tracker.state;
    let outcome: CounterfactualOutcome = "in_progress";
    let outcomeDetail = "In progress";
    let estimatedWithdrawableNetUsd = 0;

    if (st.breached) {
      outcome = "breached";
      outcomeDetail = st.breachInfo?.reason ?? "Drawdown or DLL breached";
    } else if (isInstant) {
      const elig = tracker.evaluatePayoutEligibility(
        scaledTrades.at(-1)?.exitTime ?? Math.floor(Date.now() / 1000),
        false,
      );
      if (elig?.eligible && elig.withdrawableGrossMax > 0) {
        outcome = "funded_ready";
        estimatedWithdrawableNetUsd = elig.estimatedNetAtMax;
        outcomeDetail = `Instant funded · ${formatMoneySimple(elig.withdrawableGrossMax)} gross eligible (${elig.profitSplitPct}% split)`;
      } else {
        outcome = "in_progress";
        outcomeDetail = elig?.blockingReasons[0] ?? `Buffer / days pending (${formatMoneySimple(st.netPnl)} net)`;
      }
    } else if (st.passed && passedAtTrade !== null) {
      // Simulate post-pass remaining trades inside Funded rules!
      const remaining = scaledTrades.slice(passedAtTrade);
      if (remaining.length > 0) {
        const fundedTracker = new AccountTracker({
          startingBalance: preset.startingBalance,
          accountType: "prop",
          stage: "funded",
          fundedContinuation: true,
          maxDrawdown: fundedBundle.rules.maxDrawdown,
          drawdownMode: fundedBundle.rules.drawdownMode,
          trailingBasis: fundedBundle.rules.trailingBasis,
          lockLevelDelta: fundedBundle.rules.lockLevelDelta,
          payoutLocksFloor: fundedBundle.rules.payoutLocksFloor,
          dailyLossLimit: fundedBundle.rules.dailyLossLimit,
          dailyLossMode: fundedBundle.rules.dailyLossMode,
          consistencyRule: fundedBundle.rules.consistencyRule ?? null,
          consistencyScope: fundedBundle.rules.consistencyScope,
          consistencyBasis: fundedBundle.rules.consistencyBasis,
          consistencyExactIsOver: fundedBundle.rules.consistencyExactIsOver,
          sessionClock: preset.sessionClock,
          payoutPolicy,
        });
        for (const rt of remaining) {
          fundedTracker.recordTrade(
            rt,
            utcToSessionDateKey(rt.exitTime ?? rt.entryTime, preset.sessionClock),
          );
          if (fundedTracker.state.breached) break;
        }
        const fState = fundedTracker.state;
        const elig = fundedTracker.evaluatePayoutEligibility(
          remaining.at(-1)?.exitTime ?? Math.floor(Date.now() / 1000),
          false,
        );
        if (fState.breached) {
          outcome = "breached";
          outcomeDetail = `Passed eval on trade #${passedAtTrade}, then breached in funded`;
        } else if (elig?.eligible && elig.withdrawableGrossMax > 0) {
          outcome = "funded_ready";
          estimatedWithdrawableNetUsd = elig.estimatedNetAtMax;
          outcomeDetail = `Passed eval #${passedAtTrade} · ${formatMoneySimple(elig.withdrawableGrossMax)} withdrawable now`;
        } else {
          outcome = "passed";
          outcomeDetail = `Passed eval on trade #${passedAtTrade}`;
          // Potential withdrawal estimate if they hit same excess profit in funded
          const excessAboveBuffer = Math.max(0, st.netPnl - (payoutPolicy.bufferUsd ?? 0));
          const cappedGross = computeHypotheticalWithdrawable(
            excessAboveBuffer,
            payoutPolicy,
          );
          estimatedWithdrawableNetUsd = Math.round(cappedGross * (payoutPolicy.profitSplitPct / 100) * 100) / 100;
        }
      } else {
        outcome = "passed";
        const excessAboveBuffer = Math.max(0, st.netPnl - (payoutPolicy.bufferUsd ?? 0));
        const cappedGross = computeHypotheticalWithdrawable(excessAboveBuffer, payoutPolicy);
        estimatedWithdrawableNetUsd = Math.round(cappedGross * (payoutPolicy.profitSplitPct / 100) * 100) / 100;
        outcomeDetail = `Passed eval in ${passedAtTrade} trade${passedAtTrade === 1 ? "" : "s"}`;
      }
    } else if (
      preset.profitTarget != null &&
      preset.profitTarget > 0 &&
      st.netPnl >= preset.profitTarget &&
      st.consistencyViolated
    ) {
      outcome = "consistency_blocked";
      outcomeDetail = `Target hit, blocked by ${preset.consistencyLimitPct}% consistency (${st.consistencyPct?.toFixed(0)}%)`;
    } else {
      const pct =
        preset.profitTarget && preset.profitTarget > 0
          ? Math.round((st.netPnl / preset.profitTarget) * 100)
          : 0;
      outcomeDetail = `${pct}% of target (${formatMoneySimple(st.netPnl)} net)`;
    }

    const estimatedEdgeAfterSpendUsd =
      Math.round((estimatedWithdrawableNetUsd - totalCostUsd) * 100) / 100;
    const estimatedSpendToGain =
      totalCostUsd > 0 ? estimatedWithdrawableNetUsd / totalCostUsd : null;

    const isCurrentFirm =
      Boolean(pr?.firmId && pr.firmId === preset.firmId) &&
      normalizePlanFamily(pr?.planName) === normalizePlanFamily(preset.planName);

    rows.push({
      firmId: preset.firmId,
      firmName: preset.firmName,
      planName: preset.planName,
      presetId: preset.id,
      sizeLabel: preset.sizeLabel,
      startingBalance: preset.startingBalance,
      isCurrentFirm,
      profitTarget: preset.profitTarget,
      maxLoss: preset.maxLoss,
      drawdownTypeLabel:
        evalRules.drawdownMode === "static"
          ? "Static"
          : evalRules.trailingBasis === "eod"
            ? "EOD"
            : "Intraday",
      evalConsistencyPct:
        evalRules.consistencyRule?.enabled ? evalRules.consistencyRule.maxDailyProfitPct : null,
      fundedSplitPct: payoutPolicy.profitSplitPct,
      bufferUsd: payoutPolicy.bufferUsd,
      minPayoutUsd: payoutPolicy.minPayoutUsd,
      evalCostUsd,
      activationCostUsd,
      totalCostUsd,
      outcome,
      outcomeDetail,
      tradesToPass: passedAtTrade,
      finalBalance: st.balance,
      netProfitUsd: st.netPnl,
      estimatedWithdrawableNetUsd,
      estimatedEdgeAfterSpendUsd,
      estimatedSpendToGain,
      edgeReasons: [],
    });
  }

  // Locate current row to compute delta reasons ("where user gained more edge")
  const currentRow =
    rows.find((r) => r.isCurrentFirm && r.startingBalance === targetBalance) ??
    rows.find((r) => r.firmId === pr?.firmId && r.startingBalance === targetBalance) ??
    rows.find((r) => r.isCurrentFirm) ??
    null;

  for (const r of rows) {
    const reasons: string[] = [];
    if (currentRow && r.presetId !== currentRow.presetId) {
      if (
        (r.outcome === "passed" || r.outcome === "funded_ready") &&
        (currentRow.outcome === "consistency_blocked" || currentRow.outcome === "in_progress")
      ) {
        if (r.evalConsistencyPct == null && currentRow.evalConsistencyPct != null) {
          reasons.push("No eval consistency rule");
        } else if (
          r.profitTarget != null &&
          currentRow.profitTarget != null &&
          r.profitTarget < currentRow.profitTarget
        ) {
          reasons.push(`Lower target (${formatMoneySimple(r.profitTarget)})`);
        } else {
          reasons.push("Passes eval on these trades");
        }
      }
      if (r.outcome !== "breached" && currentRow.outcome === "breached") {
        reasons.push(`Survives drawdown (${r.drawdownTypeLabel} ${formatMoneySimple(r.maxLoss)})`);
      }
      if (r.fundedSplitPct > currentRow.fundedSplitPct) {
        reasons.push(`${r.fundedSplitPct}% split vs ${currentRow.fundedSplitPct}%`);
      }
      if (r.bufferUsd === 0 && currentRow.bufferUsd > 0) {
        reasons.push("No buffer required");
      } else if (r.bufferUsd < currentRow.bufferUsd) {
        reasons.push(`Lower buffer (${formatMoneySimple(r.bufferUsd)})`);
      }
      if (r.totalCostUsd > 0 && currentRow.totalCostUsd > 0 && r.totalCostUsd < currentRow.totalCostUsd) {
        reasons.push(`Lower fee (${formatMoneySimple(r.totalCostUsd)} vs ${formatMoneySimple(currentRow.totalCostUsd)})`);
      }
    } else if (!currentRow) {
      if (r.evalConsistencyPct == null) reasons.push("No eval consistency");
      if (r.bufferUsd === 0) reasons.push("Zero buffer");
    }
    r.edgeReasons = reasons.slice(0, 3);
  }

  const outcomeRank: Record<CounterfactualOutcome, number> = {
    funded_ready: 5,
    passed: 4,
    in_progress: 3,
    consistency_blocked: 2,
    breached: 1,
  };

  rows.sort((a, b) => {
    const rankDiff = outcomeRank[b.outcome] - outcomeRank[a.outcome];
    if (rankDiff !== 0) return rankDiff;
    const edgeDiff = b.estimatedEdgeAfterSpendUsd - a.estimatedEdgeAfterSpendUsd;
    if (Math.abs(edgeDiff) > 1) return edgeDiff;
    const roiA = a.estimatedSpendToGain ?? 0;
    const roiB = b.estimatedSpendToGain ?? 0;
    if (Math.abs(roiB - roiA) > 0.01) return roiB - roiA;
    return b.netProfitUsd - a.netProfitUsd;
  });

  const bestEdgeRow = rows.find((r) => r.outcome !== "breached") ?? rows[0] ?? null;

  return {
    sessionId: session.id,
    sessionName: cfg.sessionName || "Untitled Session",
    currentFirmId: pr?.firmId ?? null,
    currentPlanName: pr?.planName ?? null,
    tradeCountUsed: scaledTradesLength(trades),
    usedFallbackSummaryTrade: usedFallback,
    currentRow,
    bestEdgeRow,
    rows,
  };
}

function scaledTradesLength(trades: SimTrade[]): number {
  return trades.length;
}

function computeHypotheticalWithdrawable(
  excessProfit: number,
  policy: ReturnType<typeof resolveBasePayoutPolicy>,
): number {
  if (excessProfit <= 0) return 0;
  let gross = excessProfit;
  if (policy.maxPayoutPctOfProfit && policy.maxPayoutPctOfProfit > 0) {
    gross = Math.min(gross, excessProfit * (policy.maxPayoutPctOfProfit / 100));
  }
  if (policy.maxPayoutUsd && policy.maxPayoutUsd > 0) {
    gross = Math.min(gross, policy.maxPayoutUsd);
  }
  return gross >= policy.minPayoutUsd ? Math.floor(gross * 100) / 100 : 0;
}

function formatMoneySimple(n: number): string {
  const abs = Math.abs(n);
  const s = abs >= 1000 && abs % 1000 === 0 ? `${abs / 1000}K` : abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return `${n < 0 ? "-" : ""}$${s}`;
}

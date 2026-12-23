import {
  PROP_PRESETS,
  type PropPreset,
  type PropPresetOverride,
} from "@/lib/prop-presets";
import { PROP_FIRM_DETAILS } from "@/lib/prop-firm-details";
import {
  normalizePlanFamily,
  resolveBasePayoutPolicy,
  resolveEffectiveSplitPct,
  resolveFundedCandidates,
} from "@/lib/prop-payout-policies";
import type { JournalEntry } from "@/lib/types";
import { buildDefaultReviewRecord, computeTrustScore } from "./reviews";
import type {
  DifficultyLevel,
  FirmEdgeMarket,
  FirmEdgeMarketRanking,
  FirmEdgeRankItem,
  FirmReviewRecord,
  MonteCarloMetrics,
  PendingRuleChange,
  RulesScoreBreakdown,
  VerifiedPlanSpec,
} from "./types";

export const MIN_JOURNAL_TRADES_FOR_SIM = 30;
export const DEFAULT_MC_ITERATIONS = 600;
export const EV_MAX_ATTEMPTS = 3;
export const EV_SCORE_WEIGHT_PCT = 82;
export const TRUST_SCORE_WEIGHT_PCT = 18;

const MAX_PHASE_TRADING_DAYS = 180;
const TARGET_BENCHMARK_BALANCE = 50_000;

/* ------------------------------------------------------------------ */
/*  Deterministic PRNG (Mulberry32)                                    */
/* ------------------------------------------------------------------ */

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/* ------------------------------------------------------------------ */
/*  Verified Plan Catalog Builder (Official Sources Only)              */
/* ------------------------------------------------------------------ */

function applyApprovedOverride(
  preset: PropPreset,
  overrides?: Record<string, PropPresetOverride>,
): PropPreset {
  const ov = overrides?.[preset.id];
  if (!ov) return preset;
  return { ...preset, ...ov };
}

function isSubsequentPhaseName(planName: string): boolean {
  return /\b(?:phase|step)\s*[234]\b/i.test(planName);
}

function stripPhaseSuffix(planName: string): string {
  return planName
    .replace(/\s*\b(?:phase|step)\s*1\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Build the deduplicated list of officially verified plans for a market.
 * - Requires non-empty official `sources` in `PROP_FIRM_DETAILS` and a `verifiedAt` date.
 * - Requires valid positive `startingBalance`, `maxLoss`, and `listPrice` (< 8% of account size
 *   to exclude corrupted/unverified fee rows).
 * - Applies ONLY `approvedRuleOverrides` (unapproved pending diffs never affect scores).
 */
export function buildVerifiedPlans(
  market: FirmEdgeMarket,
  approvedRuleOverrides?: Record<string, PropPresetOverride>,
): VerifiedPlanSpec[] {
  const marketPresets = PROP_PRESETS.filter((p) => p.market === market).map((p) =>
    applyApprovedOverride(p, approvedRuleOverrides),
  );

  // Pick canonical benchmark size (closest to $50K) per (firmId, planFamily)
  const bestEntryByKey = new Map<string, { preset: PropPreset; dist: number }>();

  for (const p of marketPresets) {
    const details = PROP_FIRM_DETAILS[p.firmId];
    if (!details || !details.sources || details.sources.length === 0) continue;
    if (!p.verifiedAt) continue;
    if (!(p.startingBalance > 0) || !(p.maxLoss > 0)) continue;

    const isEvalEntry = p.accountKind === "evaluation" && !isSubsequentPhaseName(p.planName);
    const isInstantEntry =
      p.accountKind === "funded" && p.listPrice != null && p.listPrice > 0;
    if (!isEvalEntry && !isInstantEntry) continue;

    const fee = p.listPrice ?? 0;
    // Exclude plans with missing or clearly anomalous fees (>= 8% of account size)
    if (!(fee > 0) || fee >= p.startingBalance * 0.08) continue;
    // Evaluation plans must have a verified profit target
    if (isEvalEntry && !(p.profitTarget != null && p.profitTarget > 0)) continue;

    const familyKey = `${p.firmId}::${stripPhaseSuffix(p.planName).toLowerCase()}::${
      isInstantEntry ? "instant" : "eval"
    }`;
    const dist = Math.abs(p.startingBalance - TARGET_BENCHMARK_BALANCE);
    const prev = bestEntryByKey.get(familyKey);
    if (!prev || dist < prev.dist) {
      bestEntryByKey.set(familyKey, { preset: p, dist });
    }
  }

  const plans: VerifiedPlanSpec[] = [];

  for (const { preset } of bestEntryByKey.values()) {
    const details = PROP_FIRM_DETAILS[preset.firmId]!;
    const isInstant = preset.accountKind === "funded";
    const baseName = stripPhaseSuffix(preset.planName);

    // Collect Phase 2 / Phase 3 presets if multi-step evaluation
    const evalPhases: PropPreset[] = [];
    if (!isInstant) {
      evalPhases.push(preset);
      const baseFamily = normalizePlanFamily(preset.planName);
      for (const stepNum of [2, 3]) {
        const regex = new RegExp(`\\b(?:phase|step)\\s*${stepNum}\\b`, "i");
        const nextPhase = marketPresets.find(
          (cand) =>
            cand.firmId === preset.firmId &&
            cand.accountKind === "evaluation" &&
            cand.startingBalance === preset.startingBalance &&
            regex.test(cand.planName) &&
            normalizePlanFamily(cand.planName) === baseFamily,
        );
        if (nextPhase && nextPhase.profitTarget && nextPhase.profitTarget > 0) {
          evalPhases.push(nextPhase);
        }
      }
    }

    // Resolve paired funded preset and payout policy
    const fundedPreset = isInstant
      ? preset
      : (resolveFundedCandidates(
          {
            presetId: preset.id,
            firmId: preset.firmId,
            planName: preset.planName,
            maxDrawdown: preset.maxLoss,
            drawdownMode: preset.drawdownMode === "static" ? "static" : "trailing",
            trailingBasis: preset.trailingBasis ?? "eod",
          },
          preset.startingBalance,
        )[0] ?? null);

    const fundedResolved = fundedPreset
      ? applyApprovedOverride(fundedPreset, approvedRuleOverrides)
      : null;

    const policySource = fundedResolved ?? preset;
    const payoutPolicy = resolveBasePayoutPolicy({
      presetId: policySource.id,
      firmId: policySource.firmId,
      planName: policySource.planName,
      startingBalance: policySource.startingBalance,
      maxDrawdown: policySource.maxLoss,
      lockLevelDelta: policySource.lockLevelDelta,
      payoutLocksFloor: policySource.payoutLocksFloor,
      payoutsLowerDrawdownBalance: policySource.payoutsLowerDrawdownBalance,
      minTradingDays: policySource.minTradingDays,
      minDayProfit: policySource.minDayProfit,
      consistencyLimitPct: policySource.consistencyLimitPct,
      consistencyScope: policySource.consistencyScope,
      consistencyExactIsOver: policySource.consistencyExactIsOver,
    });

    const evalFeeUsd = preset.listPrice ?? 0;
    const activationFeeUsd = preset.activationFee ?? 0;
    const resetFeeUsd = preset.resetFee ?? evalFeeUsd;

    plans.push({
      id: preset.id,
      firmId: preset.firmId,
      firmName: details.name,
      market,
      planName: baseName,
      sizeLabel: preset.sizeLabel,
      startingBalance: preset.startingBalance,
      isInstantFunded: isInstant,
      evalPhases,
      fundedPreset: fundedResolved,
      payoutPolicy,
      evalFeeUsd,
      billingModel: preset.billingModel ?? "one_time",
      activationFeeUsd,
      resetFeeUsd,
      verifiedAt: preset.verifiedAt || details.verifiedAt,
      officialSources: details.sources,
      accent: details.accent,
      monogram: details.monogram,
    });
  }

  return plans;
}

/* ------------------------------------------------------------------ */
/*  Real Journal Daily P&L Distribution                                */
/* ------------------------------------------------------------------ */

export interface JournalDistribution {
  tradeCount: number;
  tradingDaysCount: number;
  dailyRs: number[];
  riskUnitUsd: number;
  winDayRatePct: number;
}

export function extractJournalDailyDistribution(
  entries: JournalEntry[],
): JournalDistribution {
  const closed = entries.filter(
    (e) =>
      typeof e.pnl === "number" &&
      Number.isFinite(e.pnl) &&
      typeof e.date === "string" &&
      e.date.length >= 10,
  );

  const byDay = new Map<string, number>();
  for (const e of closed) {
    const dayKey = e.date.slice(0, 10);
    byDay.set(dayKey, (byDay.get(dayKey) ?? 0) + e.pnl);
  }

  const dailyPnls = [...byDay.values()];
  if (dailyPnls.length === 0) {
    return {
      tradeCount: closed.length,
      tradingDaysCount: 0,
      dailyRs: [],
      riskUnitUsd: 100,
      winDayRatePct: 0,
    };
  }

  const losingDays = dailyPnls.filter((d) => d < 0).map((d) => Math.abs(d));
  const winningDays = dailyPnls.filter((d) => d > 0);

  let riskUnitUsd = 100;
  if (losingDays.length > 0) {
    riskUnitUsd = losingDays.reduce((s, v) => s + v, 0) / losingDays.length;
  } else if (winningDays.length > 0) {
    riskUnitUsd = (winningDays.reduce((s, v) => s + v, 0) / winningDays.length) * 0.5;
  }
  riskUnitUsd = Math.max(1, riskUnitUsd);

  const dailyRs = dailyPnls.map((d) => d / riskUnitUsd);
  const winDayRatePct = (winningDays.length / dailyPnls.length) * 100;

  return {
    tradeCount: closed.length,
    tradingDaysCount: dailyPnls.length,
    dailyRs,
    riskUnitUsd,
    winDayRatePct,
  };
}

/* ------------------------------------------------------------------ */
/*  Monte Carlo Simulation (Evaluation + Funded + Fees/Resets/Split)   */
/* ------------------------------------------------------------------ */

function resolveDailyLossLimitUsd(preset: PropPreset | null): number | null {
  if (!preset) return null;
  if (preset.dailyLossLimit != null && preset.dailyLossLimit > 0) {
    return preset.dailyLossLimit;
  }
  if (preset.dailyLossPctOfDayStart != null && preset.dailyLossPctOfDayStart > 0) {
    return Math.round((preset.startingBalance * preset.dailyLossPctOfDayStart) / 100);
  }
  return null;
}

function checkConsistencySatisfied(
  bestDayProfit: number,
  totalProfit: number,
  limitPct: number | null | undefined,
  exactIsOver?: boolean,
): boolean {
  if (!limitPct || limitPct <= 0) return true;
  if (totalProfit <= 0) return false;
  const ratio = bestDayProfit / totalProfit;
  const cap = limitPct / 100;
  return exactIsOver ? ratio < cap - 1e-9 : ratio <= cap + 1e-9;
}

export function simulatePlanMonteCarlo(
  plan: VerifiedPlanSpec,
  dailyRs: number[],
  iterations = DEFAULT_MC_ITERATIONS,
): MonteCarloMetrics {
  const safeDailyRs = dailyRs.length > 0 ? dailyRs : [0];
  const rng = createMulberry32(hashSeed(plan.id));

  const baseMaxLoss =
    plan.evalPhases[0]?.maxLoss ?? plan.fundedPreset?.maxLoss ?? plan.startingBalance * 0.05;
  const firstDll = resolveDailyLossLimitUsd(plan.evalPhases[0] ?? plan.fundedPreset);

  // Size 1R (typical losing day) to 20% of max drawdown, capped at 55% of daily loss limit
  const planRiskPerDayUsd = Math.max(
    10,
    Math.min(
      baseMaxLoss * 0.2,
      firstDll != null && firstDll > 0 ? firstDll * 0.55 : Infinity,
    ),
  );

  const fundedPreset = plan.fundedPreset;
  const fundedMaxLoss = fundedPreset?.maxLoss ?? baseMaxLoss;
  const fundedDdMode =
    fundedPreset?.drawdownMode ?? plan.evalPhases[0]?.drawdownMode ?? "trailing";
  const fundedTrailBasis = fundedPreset?.trailingBasis ?? "eod";
  const fundedDll = resolveDailyLossLimitUsd(fundedPreset);
  const fundedDllMode = fundedPreset?.dailyLossMode ?? "hard";
  const policy = plan.payoutPolicy;
  const minCalendarTradingDays =
    policy.minCalendarDaysBetweenPayouts > 0
      ? Math.ceil((policy.minCalendarDaysBetweenPayouts * 5) / 7)
      : 0;

  let evalPasses = 0;
  let payoutHits = 0;
  let totalEvalDaysAll = 0;
  let totalNetPayouts = 0;
  const daysToPayoutList: number[] = [];

  for (let iter = 0; iter < iterations; iter++) {
    let passedAllEval = true;
    let evalDays = 0;

    // 1. Evaluation Phase(s)
    if (!plan.isInstantFunded) {
      for (const phase of plan.evalPhases) {
        const sb = phase.startingBalance;
        const target = phase.profitTarget ?? sb * 0.08;
        const maxLoss = phase.maxLoss;
        const ddMode = phase.drawdownMode === "static" ? "static" : "trailing";
        const trailBasis = phase.trailingBasis ?? "eod";
        const dll = resolveDailyLossLimitUsd(phase);
        const dllMode = phase.dailyLossMode ?? "hard";
        const minDays = phase.minTradingDays ?? 0;
        const hasEvalCons =
          phase.consistencyLimitPct != null &&
          phase.consistencyLimitPct > 0 &&
          phase.consistencyScope !== "payout";

        let balance = sb;
        let highWater = sb;
        let floor = sb - maxLoss;
        let bestDay = 0;
        let phaseDays = 0;
        let phasePassed = false;

        for (let d = 0; d < MAX_PHASE_TRADING_DAYS; d++) {
          const r = safeDailyRs[Math.floor(rng() * safeDailyRs.length)]!;
          let dayPnl = r * planRiskPerDayUsd;

          if (dll != null && dll > 0) {
            if (dllMode === "soft") {
              if (dayPnl < -dll) dayPnl = -dll;
            } else if (dayPnl <= -dll) {
              // Hard daily loss breach
              phaseDays++;
              break;
            }
          }

          balance += dayPnl;
          phaseDays++;
          if (dayPnl > bestDay) bestDay = dayPnl;

          if (ddMode === "trailing") {
            const peak =
              trailBasis === "live" && dayPnl > 0 ? balance + dayPnl * 0.15 : balance;
            if (peak > highWater) highWater = peak;
            let candFloor = highWater - maxLoss;
            if (
              phase.lockLevelDelta != null &&
              highWater - sb >= maxLoss + phase.lockLevelDelta
            ) {
              candFloor = Math.min(candFloor, sb + phase.lockLevelDelta);
            }
            if (candFloor > floor) floor = candFloor;
          }

          if (balance <= floor) {
            break;
          }

          const profit = balance - sb;
          if (
            profit >= target &&
            phaseDays >= minDays &&
            (!hasEvalCons ||
              checkConsistencySatisfied(
                bestDay,
                profit,
                phase.consistencyLimitPct,
                phase.consistencyExactIsOver,
              ))
          ) {
            phasePassed = true;
            break;
          }
        }

        evalDays += phaseDays;
        if (!phasePassed) {
          passedAllEval = false;
          break;
        }
      }
    }

    totalEvalDaysAll += evalDays;
    if (!passedAllEval) continue;

    evalPasses++;

    // 2. Funded Phase -> First Payout
    const sb = plan.startingBalance;
    let balance = sb;
    let highWater = sb;
    let floor = sb - fundedMaxLoss;
    let fundedDays = 0;
    let qualifyingDays = 0;
    let bestFundedDay = 0;
    const fundedRiskPerDay =
      fundedDll != null && fundedDll > 0
        ? Math.min(planRiskPerDayUsd, fundedDll * 0.55)
        : planRiskPerDayUsd;

    for (let d = 0; d < MAX_PHASE_TRADING_DAYS; d++) {
      const r = safeDailyRs[Math.floor(rng() * safeDailyRs.length)]!;
      let dayPnl = r * fundedRiskPerDay;

      if (fundedDll != null && fundedDll > 0) {
        if (fundedDllMode === "soft") {
          if (dayPnl < -fundedDll) dayPnl = -fundedDll;
        } else if (dayPnl <= -fundedDll) {
          break;
        }
      }

      balance += dayPnl;
      fundedDays++;
      if (dayPnl > bestFundedDay) bestFundedDay = dayPnl;
      if (dayPnl >= Math.max(policy.minDayProfitUsd, 0.01)) {
        qualifyingDays++;
      }

      if (fundedDdMode !== "static") {
        const peak =
          fundedTrailBasis === "live" && dayPnl > 0 ? balance + dayPnl * 0.15 : balance;
        if (peak > highWater) highWater = peak;
        let candFloor = highWater - fundedMaxLoss;
        const lockDelta = policy.lockLevelDeltaUsd ?? 0;
        if (highWater - sb >= fundedMaxLoss + lockDelta) {
          candFloor = Math.min(candFloor, sb + lockDelta);
        }
        if (candFloor > floor) floor = candFloor;
      }

      if (balance <= floor) {
        break;
      }

      const profit = balance - sb;
      if (profit <= 0) continue;
      if (policy.bufferUsd > 0 && profit <= policy.bufferUsd) continue;

      let withdrawableGross = policy.keepBufferOnWithdrawal
        ? Math.max(0, profit - policy.bufferUsd)
        : profit;

      if (policy.maxPayoutPctOfProfit != null && policy.maxPayoutPctOfProfit > 0) {
        withdrawableGross = Math.min(
          withdrawableGross,
          profit * (policy.maxPayoutPctOfProfit / 100),
        );
      }
      if (policy.maxPayoutUsd != null && policy.maxPayoutUsd > 0) {
        withdrawableGross = Math.min(withdrawableGross, policy.maxPayoutUsd);
      }

      const minPayout = Math.max(policy.minPayoutUsd, 50);
      const daysOk =
        qualifyingDays >= policy.minQualifyingDays && fundedDays >= minCalendarTradingDays;
      const consOk = checkConsistencySatisfied(
        bestFundedDay,
        profit,
        policy.payoutConsistencyPct,
        policy.payoutConsistencyExactIsOver,
      );

      if (withdrawableGross >= minPayout && daysOk && consOk) {
        const splitPct = resolveEffectiveSplitPct(policy, 0, profit);
        const netPayout = withdrawableGross * (splitPct / 100);
        payoutHits++;
        totalNetPayouts += netPayout;
        daysToPayoutList.push(evalDays + fundedDays);
        break;
      }
    }
  }

  // 3. Expected Value After Fees (3-attempt renewal model: 1 initial + up to 2 resets)
  const pPass = evalPasses / iterations;
  const pPayout = payoutHits / iterations;
  const q = 1 - pPayout;

  let expectedAttempts = 0;
  for (let k = 0; k < EV_MAX_ATTEMPTS; k++) {
    expectedAttempts += Math.pow(q, k);
  }
  const expectedResets = Math.max(0, expectedAttempts - 1);
  const probPayoutWithinAttempts = 1 - Math.pow(q, EV_MAX_ATTEMPTS);

  const avgEvalDays = totalEvalDaysAll / iterations;
  const avgEvalMonths =
    plan.billingModel === "monthly" && !plan.isInstantFunded
      ? Math.max(1, Math.ceil(Math.max(1, avgEvalDays) / 21))
      : 1;
  const initialEvalCost = plan.evalFeeUsd * avgEvalMonths;
  const resetUnitCost = plan.resetFeeUsd > 0 ? plan.resetFeeUsd : plan.evalFeeUsd;
  const expectedFeesUsd =
    initialEvalCost +
    expectedResets * resetUnitCost +
    expectedAttempts * pPass * plan.activationFeeUsd;

  const avgNetPayoutUsd = payoutHits > 0 ? totalNetPayouts / payoutHits : 0;
  const expectedValueUsd = probPayoutWithinAttempts * avgNetPayoutUsd - expectedFeesUsd;

  return {
    iterations,
    passRatePct: Number((pPass * 100).toFixed(1)),
    firstPayoutRatePct: Number((pPayout * 100).toFixed(1)),
    medianDaysToPayout: median(daysToPayoutList),
    expectedValueUsd: Math.round(expectedValueUsd),
    expectedAttempts: Number(expectedAttempts.toFixed(2)),
    expectedResets: Number(expectedResets.toFixed(2)),
    expectedFeesUsd: Math.round(expectedFeesUsd),
    avgNetPayoutUsd: Math.round(avgNetPayoutUsd),
    planRiskPerDayUsd: Math.round(planRiskPerDayUsd),
  };
}

/* ------------------------------------------------------------------ */
/*  Rules-Only Scoring (< 30 Real Journal Trades Fallback)             */
/* ------------------------------------------------------------------ */

export function computeRulesOnlyScore(plan: VerifiedPlanSpec): RulesScoreBreakdown {
  const firstPhase = plan.evalPhases[0] ?? plan.fundedPreset;
  const fundedPhase = plan.fundedPreset ?? firstPhase;
  const maxLoss = firstPhase?.maxLoss ?? plan.startingBalance * 0.05;
  const ddPct = (maxLoss / plan.startingBalance) * 100;
  const ddMode = firstPhase?.drawdownMode ?? "dynamic";
  const trailBasis = firstPhase?.trailingBasis ?? "eod";
  const fundedIsTrailing = (fundedPhase?.drawdownMode ?? ddMode) !== "static";

  // 1. Drawdown generosity (0-100, weight 25%)
  // Trailing drawdown (especially intraday live trailing) is dramatically harder than static.
  let drawdownScore = Math.min(100, Math.max(15, (ddPct / 10) * 72 + 16));
  if (ddMode === "static" && !fundedIsTrailing) {
    drawdownScore = Math.min(100, drawdownScore + 18);
  } else if (trailBasis === "live") {
    drawdownScore = Math.max(10, drawdownScore - 26);
  } else {
    // EOD trailing drawdown still traps traders near buffer
    drawdownScore = Math.max(12, drawdownScore - 10);
  }

  // 2. Target-to-Drawdown ratio (0-100, weight 18%)
  let targetRatioScore = 92;
  if (!plan.isInstantFunded) {
    const totalTarget = plan.evalPhases.reduce((s, ph) => s + (ph.profitTarget ?? 0), 0);
    const ratio = totalTarget / Math.max(1, maxLoss);
    const phasePenalty = Math.max(0, plan.evalPhases.length - 1) * 8;
    targetRatioScore = Math.min(100, Math.max(15, 112 - ratio * 32 - phasePenalty));
  }

  // 3. Payout terms: 5+ profitable days per payout, buffer, split, cap (0-100, weight 30%)
  // Requiring 5+ profitable days per payout request plus a payout buffer is the single hardest ongoing hurdle.
  const policy = plan.payoutPolicy;
  let payoutTermsScore = Math.min(100, Math.max(40, (policy.profitSplitPct - 50) * 2));
  if (policy.minQualifyingDays >= 8) {
    payoutTermsScore -= 34;
  } else if (policy.minQualifyingDays >= 5) {
    payoutTermsScore -= 24;
    if (policy.minDayProfitUsd >= 100) payoutTermsScore -= 6;
  } else if (policy.minQualifyingDays >= 3) {
    payoutTermsScore -= 10;
  }
  if (policy.bufferUsd > 0) {
    payoutTermsScore -= policy.keepBufferOnWithdrawal ? 20 : 12;
  }
  if (policy.maxPayoutUsd != null && policy.maxPayoutUsd < maxLoss * 1.2) payoutTermsScore -= 10;
  if (policy.minCalendarDaysBetweenPayouts >= 14) payoutTermsScore -= 6;
  payoutTermsScore = Math.min(100, Math.max(10, payoutTermsScore));

  // 4. Rule friction: consistency & daily loss limit (0-100, weight 15%)
  let frictionScore = 95;
  const evalCons = firstPhase?.consistencyLimitPct ?? null;
  if (evalCons != null && evalCons > 0) {
    frictionScore -= evalCons <= 25 ? 28 : evalCons <= 40 ? 18 : 10;
  }
  if (policy.payoutConsistencyPct != null && policy.payoutConsistencyPct > 0) {
    frictionScore -= policy.payoutConsistencyPct <= 25 ? 25 : 14;
  }
  const dll = resolveDailyLossLimitUsd(firstPhase ?? null);
  if (dll != null && dll > 0) {
    frictionScore -= firstPhase?.dailyLossMode === "soft" ? 5 : 14;
  }
  frictionScore = Math.min(100, Math.max(15, frictionScore));

  // 5. Fee efficiency: total entry cost relative to drawdown budget (0-100, weight 12%)
  const totalUpfront = plan.evalFeeUsd + plan.activationFeeUsd;
  const costToDdRatio = totalUpfront / Math.max(1, maxLoss);
  let feeEfficiencyScore = Math.min(100, Math.max(15, 100 - costToDdRatio * 185));
  if (plan.billingModel === "monthly") feeEfficiencyScore = Math.max(15, feeEfficiencyScore - 6);

  const total = Math.round(
    drawdownScore * 0.25 +
      targetRatioScore * 0.18 +
      payoutTermsScore * 0.30 +
      frictionScore * 0.15 +
      feeEfficiencyScore * 0.12,
  );

  return {
    drawdownScore: Math.round(drawdownScore),
    targetRatioScore: Math.round(targetRatioScore),
    payoutTermsScore: Math.round(payoutTermsScore),
    frictionScore: Math.round(frictionScore),
    feeEfficiencyScore: Math.round(feeEfficiencyScore),
    total: Math.min(100, Math.max(0, total)),
  };
}

/* ------------------------------------------------------------------ */
/*  Composite Ranking & Difficulty                                     */
/* ------------------------------------------------------------------ */

export function classifyDifficulty(
  basis: "monte_carlo" | "rules_only",
  sim: MonteCarloMetrics | null,
  rulesScore: RulesScoreBreakdown,
  plan?: VerifiedPlanSpec,
): DifficultyLevel {
  if (basis === "monte_carlo" && sim) {
    if (sim.firstPayoutRatePct >= 45) return "easy";
    if (sim.firstPayoutRatePct >= 20) return "moderate";
    return "hard";
  }

  // Structural difficulty guardrails for the hardest real-world prop rules:
  // 5+ profitable days per payout + trailing drawdown + buffer
  const firstPhase = plan?.evalPhases[0] ?? plan?.fundedPreset;
  const fundedPhase = plan?.fundedPreset ?? firstPhase;
  const hasTrailingDd = Boolean(
    plan &&
      ((firstPhase?.drawdownMode ?? "dynamic") !== "static" ||
        (fundedPhase?.drawdownMode ?? "dynamic") !== "static"),
  );
  const hasLiveTrailing = Boolean(
    plan && (firstPhase?.trailingBasis === "live" || fundedPhase?.trailingBasis === "live"),
  );
  const has5PlusWinDays = Boolean(plan && plan.payoutPolicy.minQualifyingDays >= 5);
  const hasBuffer = Boolean(plan && plan.payoutPolicy.bufferUsd > 0);

  if (has5PlusWinDays && hasTrailingDd && hasBuffer) return "hard";
  if (hasLiveTrailing && (has5PlusWinDays || hasBuffer)) return "hard";

  const difficultyComposite =
    rulesScore.drawdownScore * 0.30 +
    rulesScore.payoutTermsScore * 0.35 +
    rulesScore.targetRatioScore * 0.20 +
    rulesScore.frictionScore * 0.15;

  if (has5PlusWinDays && (hasTrailingDd || hasBuffer)) {
    return difficultyComposite >= 56 ? "moderate" : "hard";
  }
  if (difficultyComposite >= 72) return "easy";
  if (difficultyComposite >= 54) return "moderate";
  return "hard";
}

export function normalizeEvScore(ev: number, minEv: number, maxEv: number): number {
  if (Math.abs(maxEv - minEv) < 1e-6) {
    return ev > 0 ? 75 : ev === 0 ? 50 : 25;
  }
  const rel = (ev - minEv) / (maxEv - minEv);
  if (ev <= 0) {
    return Math.round(10 + rel * 38); // 10..48
  }
  return Math.round(50 + rel * 48); // 50..98
}

export function combineCompositeScore(
  primaryScore: number,
  trustScore: number | null,
): number {
  if (trustScore == null) return Math.min(100, Math.max(0, Math.round(primaryScore)));
  return Math.min(
    100,
    Math.max(
      0,
      Math.round(
        (primaryScore * EV_SCORE_WEIGHT_PCT + trustScore * TRUST_SCORE_WEIGHT_PCT) / 100,
      ),
    ),
  );
}

export interface RankMarketOptions {
  approvedRuleOverrides?: Record<string, PropPresetOverride>;
  reviewsByFirm?: Record<string, FirmReviewRecord>;
  pendingRuleChanges?: PendingRuleChange[];
  iterations?: number;
}

export function rankMarketPlans(
  market: FirmEdgeMarket,
  entries: JournalEntry[],
  options: RankMarketOptions = {},
): FirmEdgeMarketRanking {
  const dist = extractJournalDailyDistribution(entries);
  const insufficientData = dist.tradeCount < MIN_JOURNAL_TRADES_FOR_SIM;
  const basis = insufficientData ? "rules_only" : "monte_carlo";
  const iterations = options.iterations ?? DEFAULT_MC_ITERATIONS;

  const plans = buildVerifiedPlans(market, options.approvedRuleOverrides);

  const pendingByPreset = new Map<string, PendingRuleChange[]>();
  const pendingByFirm = new Map<string, PendingRuleChange[]>();
  for (const ch of options.pendingRuleChanges ?? []) {
    const arrP = pendingByPreset.get(ch.presetId) ?? [];
    arrP.push(ch);
    pendingByPreset.set(ch.presetId, arrP);

    const arrF = pendingByFirm.get(ch.firmId) ?? [];
    arrF.push(ch);
    pendingByFirm.set(ch.firmId, arrF);
  }

  const interim = plans.map((plan) => {
    const rulesScore = computeRulesOnlyScore(plan);
    const simulation = insufficientData
      ? null
      : simulatePlanMonteCarlo(plan, dist.dailyRs, iterations);
    const review =
      options.reviewsByFirm?.[plan.firmId] ?? buildDefaultReviewRecord(plan.firmId);
    const trustScore = computeTrustScore(review);
    const pendingChanges =
      pendingByPreset.get(plan.id) ??
      (pendingByFirm.get(plan.firmId) ?? []).filter(
        (c) => c.presetId === plan.id || c.presetId === plan.fundedPreset?.id,
      );

    return {
      plan,
      rulesScore,
      simulation,
      review,
      trustScore,
      pendingChanges,
    };
  });

  const evValues = interim
    .map((x) => x.simulation?.expectedValueUsd)
    .filter((v): v is number => v != null && Number.isFinite(v));
  const minEv = evValues.length > 0 ? Math.min(...evValues) : 0;
  const maxEv = evValues.length > 0 ? Math.max(...evValues) : 0;

  const scored: FirmEdgeRankItem[] = interim.map((item) => {
    const evScore =
      item.simulation != null
        ? normalizeEvScore(item.simulation.expectedValueUsd, minEv, maxEv)
        : null;
    const primaryScore = evScore ?? item.rulesScore.total;
    const score = combineCompositeScore(primaryScore, item.trustScore);
    const difficulty = classifyDifficulty(basis, item.simulation, item.rulesScore, item.plan);

    return {
      rank: 0,
      plan: item.plan,
      score,
      evScore,
      rulesScore: item.rulesScore,
      trustScore: item.trustScore,
      difficulty,
      simulation: item.simulation,
      review: item.review,
      hasPendingRuleChange: item.pendingChanges.length > 0,
      pendingChanges: item.pendingChanges,
      otherPlans: [],
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const evA = a.simulation?.expectedValueUsd ?? a.rulesScore.total;
    const evB = b.simulation?.expectedValueUsd ?? b.rulesScore.total;
    if (evB !== evA) return evB - evA;
    return a.plan.evalFeeUsd - b.plan.evalFeeUsd;
  });

  // Deduplicate to ONE row per firm (surface each firm's highest-scoring plan,
  // keeping runner-up plans on `otherPlans` so the popover can inspect them).
  const uniqueFirms: FirmEdgeRankItem[] = [];
  const firmLeadMap = new Map<string, FirmEdgeRankItem>();
  for (const item of scored) {
    const existing = firmLeadMap.get(item.plan.firmId);
    if (!existing) {
      firmLeadMap.set(item.plan.firmId, item);
      uniqueFirms.push(item);
    } else {
      existing.otherPlans.push(item);
      if (item.hasPendingRuleChange) {
        existing.hasPendingRuleChange = true;
        const seenIds = new Set(existing.pendingChanges.map((c) => c.id));
        for (const ch of item.pendingChanges) {
          if (!seenIds.has(ch.id)) existing.pendingChanges.push(ch);
        }
      }
    }
  }

  uniqueFirms.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  return {
    market,
    basis,
    insufficientData,
    tradeCount: dist.tradeCount,
    minTradesRequired: MIN_JOURNAL_TRADES_FOR_SIM,
    hero: uniqueFirms[0] ?? null,
    rows: uniqueFirms.slice(1),
    allItems: uniqueFirms,
    formula: {
      basis,
      evWeightPct: EV_SCORE_WEIGHT_PCT,
      trustWeightPct: TRUST_SCORE_WEIGHT_PCT,
      minTradesRequired: MIN_JOURNAL_TRADES_FOR_SIM,
      iterations,
      maxAttempts: EV_MAX_ATTEMPTS,
      summary:
        basis === "monte_carlo"
          ? `${EV_SCORE_WEIGHT_PCT}% Expected Value (after fees, split, caps & up to ${EV_MAX_ATTEMPTS - 1} resets across ${iterations} paths) + ${TRUST_SCORE_WEIGHT_PCT}% verified Review Trust (or 100% EV when review API is unrated).`
          : `Under ${MIN_JOURNAL_TRADES_FOR_SIM} real journal trades: ranked on verified official rules alone (drawdown, target/DD, split/buffer/cap, friction, fee efficiency) + ${TRUST_SCORE_WEIGHT_PCT}% verified Review Trust when available.`,
    },
  };
}

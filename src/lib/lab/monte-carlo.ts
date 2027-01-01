import { PROP_PRESETS, type PropPreset } from "../prop-presets";
import type { Challenge } from "../types";

/* ------------------------------------------------------------------ */
/*  Prop-Firm Monte Carlo Pass-Odds Simulator                          */
/* ------------------------------------------------------------------ */

export type MonteCarloDrawdownMode = "eod" | "intraday" | "static";

export type MonteCarloRules = Pick<
  MonteCarloInput,
  "targetUsd" | "maxDrawdownUsd" | "drawdownMode" | "lockProfitUsd" | "dailyLossLimitUsd"
>;

export type ChallengeMonteCarloRulesResult =
  | {
      ok: true;
      rules: MonteCarloRules;
      startingBalance: number | null;
    }
  | {
      ok: false;
      reason: string;
      missingFields: string[];
    };

export interface MonteCarloInput {
  targetUsd: number;
  maxDrawdownUsd: number;
  drawdownMode: MonteCarloDrawdownMode;
  /** Optional profit delta above 0 where trailing floor locks (e.g. +maxDrawdown + 100). */
  lockProfitUsd?: number | null;
  dailyLossLimitUsd?: number | null;
  /** Win probability in [0, 1]. */
  winRate: number;
  /** Average winning trade in R multiples (e.g. 1.6). */
  avgWinR: number;
  /** Average losing trade in R multiples (default 1.0). */
  avgLossR?: number;
  riskPerTradeUsd: number;
  /** Optional minimum permitted risk floor for sensitivity scenarios. */
  minRiskPerTradeUsd?: number;
  tradesPerDay: number;
  runs?: number;
  maxDays?: number;
  seed?: number;
}

export interface MonteCarloPath {
  outcome: "pass" | "fail" | "open";
  /** Cumulative P&L at the end of each simulated trading day (day 0 = 0). */
  points: number[];
}

export interface MonteCarloSensitivity {
  label: string;
  passRatePct: number;
}

export interface MonteCarloResult {
  passRatePct: number;
  failRatePct: number;
  timeoutRatePct: number;
  medianDaysToPass: number | null;
  samplePaths: MonteCarloPath[];
  sensitivities: MonteCarloSensitivity[];
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convert an edgebook PropPreset into rule parameters for Monte Carlo simulation. */
export function monteCarloRulesFromPreset(preset: PropPreset): MonteCarloRules {
  const mode: MonteCarloDrawdownMode =
    preset.drawdownMode === "static"
      ? "static"
      : preset.trailingBasis === "eod"
        ? "eod"
        : "intraday";

  return {
    targetUsd: preset.profitTarget ?? 3000,
    maxDrawdownUsd: preset.maxLoss,
    drawdownMode: mode,
    lockProfitUsd: preset.lockLevelDelta != null ? preset.maxLoss + preset.lockLevelDelta : null,
    dailyLossLimitUsd: preset.dailyLossLimit,
  };
}

/**
 * Derive Monte Carlo simulation rules directly from a user's created Challenge
 * (both preset-backed and custom-rule challenges). Never invents missing
 * target/drawdown figures or falls back to an unrelated prop firm.
 */
export function monteCarloRulesFromChallenge(challenge: Challenge): ChallengeMonteCarloRulesResult {
  const preset = challenge.presetId
    ? (PROP_PRESETS.find((p) => p.id === challenge.presetId) ?? null)
    : null;

  const startingBalance =
    typeof challenge.startingBalance === "number" && Number.isFinite(challenge.startingBalance)
      ? challenge.startingBalance
      : (preset?.startingBalance ?? null);

  let targetUsd: number | null = null;
  if (
    typeof challenge.targetBalance === "number" &&
    Number.isFinite(challenge.targetBalance) &&
    startingBalance != null
  ) {
    const delta = challenge.targetBalance - startingBalance;
    if (delta > 0) targetUsd = delta;
  } else if (challenge.accountKind !== "funded" && preset?.profitTarget != null && preset.profitTarget > 0) {
    targetUsd = preset.profitTarget;
  }

  let maxDrawdownUsd: number | null = null;
  if (
    typeof challenge.maxDrawdown === "number" &&
    Number.isFinite(challenge.maxDrawdown) &&
    challenge.maxDrawdown > 0
  ) {
    maxDrawdownUsd = challenge.maxDrawdown;
  } else if (preset && preset.maxLoss > 0) {
    maxDrawdownUsd = preset.maxLoss;
  }

  if (challenge.accountKind === "funded" && (targetUsd == null || targetUsd <= 0)) {
    return {
      ok: false,
      reason: `${challenge.name} is a funded account with no evaluation profit target. Switch to an evaluation account or add a target balance in Accounts to simulate Pass Odds.`,
      missingFields: ["Profit target"],
    };
  }

  const missingFields: string[] = [];
  if (targetUsd == null || targetUsd <= 0) missingFields.push("Profit target");
  if (maxDrawdownUsd == null || maxDrawdownUsd <= 0) missingFields.push("Maximum drawdown");

  if (missingFields.length > 0 || targetUsd == null || maxDrawdownUsd == null) {
    return {
      ok: false,
      reason: `${challenge.name} is missing ${missingFields.join(" and ").toLowerCase()}. Add the missing evaluation rules in Accounts to run a Pass Odds simulation.`,
      missingFields,
    };
  }

  const rawMode = challenge.drawdownMode ?? preset?.drawdownMode ?? "static";
  const rawBasis = challenge.trailingBasis ?? preset?.trailingBasis ?? null;
  const drawdownMode: MonteCarloDrawdownMode =
    rawMode === "static"
      ? "static"
      : rawBasis === "eod"
        ? "eod"
        : "intraday";

  let lockProfitUsd: number | null = null;
  if (drawdownMode !== "static") {
    if (typeof challenge.lockLevelDelta === "number" && Number.isFinite(challenge.lockLevelDelta)) {
      lockProfitUsd = maxDrawdownUsd + challenge.lockLevelDelta;
    } else if (
      typeof challenge.drawdownFloor === "number" &&
      Number.isFinite(challenge.drawdownFloor) &&
      startingBalance != null &&
      challenge.drawdownFloor >= startingBalance
    ) {
      lockProfitUsd = maxDrawdownUsd + (challenge.drawdownFloor - startingBalance);
    } else if (preset?.lockLevelDelta != null) {
      lockProfitUsd = maxDrawdownUsd + preset.lockLevelDelta;
    }
  }

  let dailyLossLimitUsd: number | null = null;
  if (typeof challenge.dailyLossLimit === "number" && Number.isFinite(challenge.dailyLossLimit) && challenge.dailyLossLimit > 0) {
    dailyLossLimitUsd = challenge.dailyLossLimit;
  } else if (challenge.dailyLossLimit === undefined && preset?.dailyLossLimit != null && preset.dailyLossLimit > 0) {
    dailyLossLimitUsd = preset.dailyLossLimit;
  }

  return {
    ok: true,
    startingBalance,
    rules: {
      targetUsd,
      maxDrawdownUsd,
      drawdownMode,
      lockProfitUsd,
      dailyLossLimitUsd,
    },
  };
}

function simulateRuns(input: MonteCarloInput): Omit<MonteCarloResult, "sensitivities"> {
  const runs = Math.max(1, Math.min(5000, Math.round(input.runs ?? 1000)));
  const maxDays = Math.max(1, Math.min(250, Math.round(input.maxDays ?? 40)));
  const tradesPerDay = Math.max(1, Math.min(50, Math.round(input.tradesPerDay)));
  const winRate = Math.min(1, Math.max(0, input.winRate));
  const avgWinUsd = Math.max(0, input.avgWinR) * Math.max(1, input.riskPerTradeUsd);
  const avgLossUsd = Math.max(0.01, input.avgLossR ?? 1) * Math.max(1, input.riskPerTradeUsd);
  const rng = createRng(input.seed ?? 1337);

  let passed = 0;
  let failed = 0;
  const passDays: number[] = [];
  const samplePaths: MonteCarloPath[] = [];
  const sampleStep = Math.max(1, Math.floor(runs / 40));

  for (let r = 0; r < runs; r++) {
    let pnl = 0;
    let peak = 0;
    let floor = -Math.abs(input.maxDrawdownUsd);
    let outcome: MonteCarloPath["outcome"] = "open";
    const capture = r % sampleStep === 0 && samplePaths.length < 40;
    const points = capture ? [0] : [];

    for (let day = 1; day <= maxDays; day++) {
      let dayPnl = 0;
      for (let t = 0; t < tradesPerDay; t++) {
        const win = rng() < winRate;
        const delta = win ? avgWinUsd : -avgLossUsd;
        pnl += delta;
        dayPnl += delta;

        if (input.drawdownMode === "intraday" && pnl > peak) {
          peak = pnl;
          const nextFloor = peak - Math.abs(input.maxDrawdownUsd);
          floor = input.lockProfitUsd != null && peak >= input.lockProfitUsd ? Math.min(nextFloor, input.lockProfitUsd - Math.abs(input.maxDrawdownUsd)) : nextFloor;
        }

        if (pnl <= floor) {
          outcome = "fail";
          break;
        }
        if (pnl >= input.targetUsd) {
          outcome = "pass";
          break;
        }
        if (input.dailyLossLimitUsd != null && input.dailyLossLimitUsd > 0 && dayPnl <= -input.dailyLossLimitUsd) {
          break;
        }
      }

      if (outcome === "open" && input.drawdownMode === "eod" && pnl > peak) {
        peak = pnl;
        const nextFloor = peak - Math.abs(input.maxDrawdownUsd);
        floor = input.lockProfitUsd != null && peak >= input.lockProfitUsd ? Math.min(nextFloor, input.lockProfitUsd - Math.abs(input.maxDrawdownUsd)) : nextFloor;
      }

      if (capture) points.push(Math.round(pnl));

      if (outcome === "pass") {
        passed += 1;
        passDays.push(day);
        break;
      }
      if (outcome === "fail") {
        failed += 1;
        break;
      }
    }

    if (capture) samplePaths.push({ outcome, points });
  }

  passDays.sort((a, b) => a - b);
  const medianDaysToPass =
    passDays.length > 0 ? passDays[Math.floor(passDays.length / 2)] : null;

  return {
    passRatePct: Math.round((passed / runs) * 100),
    failRatePct: Math.round((failed / runs) * 100),
    timeoutRatePct: Math.max(0, 100 - Math.round((passed / runs) * 100) - Math.round((failed / runs) * 100)),
    medianDaysToPass,
    samplePaths,
  };
}

/** Run Monte Carlo prop evaluation simulation + 3 sensitivity comparisons. */
export function runMonteCarlo(input: MonteCarloInput): MonteCarloResult {
  const base = simulateRuns(input);

  const minRiskFloor = Math.max(1, Math.round(input.minRiskPerTradeUsd ?? 25));
  const currentRisk = Math.round(input.riskPerTradeUsd);
  const reducedRisk = Math.max(minRiskFloor, Math.round(input.riskPerTradeUsd * 0.8));
  const altRiskUsd =
    reducedRisk < currentRisk
      ? reducedRisk
      : Math.max(currentRisk + 25, Math.round(input.riskPerTradeUsd * 1.25));

  const betterWin = simulateRuns({
    ...input,
    runs: Math.min(500, input.runs ?? 1000),
    winRate: Math.min(0.95, input.winRate + 0.04),
  });
  const altRisk = simulateRuns({
    ...input,
    runs: Math.min(500, input.runs ?? 1000),
    riskPerTradeUsd: altRiskUsd,
  });
  const biggerWinners = simulateRuns({
    ...input,
    runs: Math.min(500, input.runs ?? 1000),
    avgWinR: Number((input.avgWinR + 0.2).toFixed(2)),
  });

  return {
    ...base,
    sensitivities: [
      { label: `Win +4% (${Math.round(Math.min(0.95, input.winRate + 0.04) * 100)}%)`, passRatePct: betterWin.passRatePct },
      { label: `Risk $${altRiskUsd} instead of $${currentRisk}`, passRatePct: altRisk.passRatePct },
      { label: `Let winners run to ${(input.avgWinR + 0.2).toFixed(1)}R`, passRatePct: biggerWinners.passRatePct },
    ],
  };
}

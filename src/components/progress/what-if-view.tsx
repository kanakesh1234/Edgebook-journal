"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
import type { Challenge, CurrencyCode, JournalEntry } from "@/lib/types";
import type { StatUnit } from "@/lib/stats";
import { sortEntriesChronologically } from "@/lib/stats-behaviour";
import { computeStopTargetMatrix, whatIfReplay, type WhatIfRules } from "@/lib/review/what-if";
import { runMonteCarlo } from "@/lib/lab/monte-carlo";
import { currencySymbol, formatDateMedium, formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { EquityCurve, type CurvePoint, type CurveTone } from "@/components/charts/equity-curve";

const RISK_LADDER = [150, 200, 250, 350, 500] as const;

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

interface RuleState {
  maxDailyLoss: number | null;
  dailyProfitCap: number | null;
  maxTrades: number | null;
  consecLoss: number | null;
  cooldownMins: number | null;
}

const DEFAULT_RULES: RuleState = {
  maxDailyLoss: null,
  dailyProfitCap: null,
  maxTrades: null,
  consecLoss: null,
  cooldownMins: null,
};

function buildNiceLevels(maxExcursion: number, fallback: number[]): (number | null)[] {
  if (!Number.isFinite(maxExcursion) || maxExcursion <= 0) {
    return [null, ...fallback];
  }
  const step =
    maxExcursion <= 40
      ? 5
      : maxExcursion <= 120
        ? 10
        : maxExcursion <= 350
          ? 25
          : maxExcursion <= 1200
            ? 50
            : maxExcursion <= 4000
              ? 100
              : 250;

  const picked: number[] = [];
  for (const frac of [0.3, 0.5, 0.7, 0.9]) {
    const raw = Math.max(step, Math.round((maxExcursion * frac) / step) * step);
    const prev = picked[picked.length - 1] ?? 0;
    picked.push(raw > prev ? raw : prev + step);
  }
  return [null, ...picked];
}

function computeAdaptiveMatrixLevels(entries: JournalEntry[]): {
  stopLevels: (number | null)[];
  targetLevels: (number | null)[];
  maxDayLoss: number;
  maxDayProfit: number;
  maxTradesInDay: number;
  maxConsecLosses: number;
  hasMultiTradeDay: boolean;
} {
  const byDay = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const list = byDay.get(e.date);
    if (list) list.push(e);
    else byDay.set(e.date, [e]);
  }

  let maxDayLoss = 0;
  let maxDayProfit = 0;
  let maxTradesInDay = 0;
  let maxConsecLosses = 0;
  let hasMultiTradeDay = false;

  for (const dayEntries of byDay.values()) {
    if (dayEntries.length > 1) hasMultiTradeDay = true;
    if (dayEntries.length > maxTradesInDay) maxTradesInDay = dayEntries.length;
    const sorted = sortEntriesChronologically(dayEntries);
    let cum = 0;
    let consec = 0;
    for (const e of sorted) {
      cum += e.pnl;
      if (cum < 0 && -cum > maxDayLoss) maxDayLoss = -cum;
      if (cum > 0 && cum > maxDayProfit) maxDayProfit = cum;
      if (e.pnl < 0) {
        consec += 1;
        if (consec > maxConsecLosses) maxConsecLosses = consec;
      } else if (e.pnl > 0) {
        consec = 0;
      }
    }
  }

  return {
    stopLevels: buildNiceLevels(maxDayLoss, [300, 450, 600, 800]),
    targetLevels: buildNiceLevels(maxDayProfit, [500, 700, 900, 1200]),
    maxDayLoss,
    maxDayProfit,
    maxTradesInDay,
    maxConsecLosses,
    hasMultiTradeDay,
  };
}

function buildRCurve(entries: JournalEntry[]): CurvePoint[] {
  const byDay = new Map<string, number>();
  for (const e of entries) {
    if (e.rr == null || !Number.isFinite(e.rr)) continue;
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.rr);
  }
  const dates = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
  if (dates.length === 0) return [];
  let running = 0;
  const pts: CurvePoint[] = [{ date: dates[0]!, equity: 0, pnl: 0, kind: "start" }];
  for (const date of dates) {
    const r = byDay.get(date) ?? 0;
    running += r;
    pts.push({ date, equity: running, pnl: r, kind: "day" });
  }
  return pts;
}

export function WhatIfView({
  entries,
  unit,
  currency,
  startingEquity,
  targetEquity = 0,
  maxDrawdown = 0,
  challenge = null,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
  startingEquity: number;
  targetEquity?: number;
  maxDrawdown?: number;
  challenge?: Challenge | null;
}) {
  const reduce = useReducedMotion();

  const {
    stopLevels,
    targetLevels,
    maxDayLoss,
    maxDayProfit,
    maxTradesInDay,
    maxConsecLosses,
    hasMultiTradeDay,
  } = useMemo(() => computeAdaptiveMatrixLevels(entries), [entries]);

  const dailyLossCap =
    challenge?.dailyLossLimit != null && challenge.dailyLossLimit > 0
      ? challenge.dailyLossLimit
      : challenge?.dailyLossPctOfDayStart != null &&
          challenge.dailyLossPctOfDayStart > 0 &&
          challenge.startingBalance != null &&
          challenge.startingBalance > 0
        ? (challenge.startingBalance * challenge.dailyLossPctOfDayStart) / 100
        : challenge?.maxDrawdown != null && challenge.maxDrawdown > 0
          ? challenge.maxDrawdown
          : maxDrawdown > 0
            ? maxDrawdown
            : 0;

  const profitTarget =
    challenge?.targetBalance != null &&
    challenge.startingBalance != null &&
    challenge.targetBalance > challenge.startingBalance
      ? challenge.targetBalance - challenge.startingBalance
      : targetEquity > startingEquity
        ? targetEquity - startingEquity
        : 0;

  const consistentProfitCap =
    challenge?.consistencyLimitPct != null &&
    challenge.consistencyLimitPct > 0 &&
    challenge.consistencyLimitPct < 100 &&
    profitTarget > 0
      ? Math.round((profitTarget * challenge.consistencyLimitPct) / 100)
      : 0;

  const dailyProfitGoal =
    challenge?.dailyProfitTarget != null && challenge.dailyProfitTarget > 0
      ? challenge.dailyProfitTarget
      : consistentProfitCap > 0
        ? consistentProfitCap
        : profitTarget > 0
          ? profitTarget
          : dailyLossCap;

  const stepDailyLossMax =
    challenge?.dailyLossSteps?.reduce((hi, s) => Math.max(hi, s.newLimit ?? 0), 0) ?? 0;

  const stepFor = (ceiling: number) =>
    ceiling <= 150
      ? 1
      : ceiling <= 500
        ? 5
        : ceiling <= 2000
          ? 10
          : ceiling <= 5000
            ? 25
            : ceiling <= 15000
              ? 50
              : 100;

  const lossCeiling = Math.max(maxDayLoss * 1.15, dailyLossCap, stepDailyLossMax, 50);
  const lossSliderStep = stepFor(lossCeiling);
  const lossSliderMax = Math.ceil(lossCeiling / lossSliderStep) * lossSliderStep;

  const profitCeiling = Math.max(maxDayProfit * 1.15, dailyProfitGoal, 50);
  const profitSliderStep = stepFor(profitCeiling);
  const profitSliderMax = Math.ceil(profitCeiling / profitSliderStep) * profitSliderStep;

  const maxTradesLimit = Math.max(4, maxTradesInDay, challenge?.tradeLimit ?? 0);
  const maxConsecLimit = Math.max(3, maxConsecLosses);

  const [state, setState] = useState<RuleState>(DEFAULT_RULES);
  const challengeId = challenge?.id ?? null;
  useEffect(() => {
    setState(DEFAULT_RULES);
  }, [challengeId]);
  const sym = currencySymbol(currency);

  // Sliders/thumbs read `state` (instant). The heavy replay reads `live` (deferred), so dragging never
  // waits on recomputation and React can drop stale frames while the finger keeps moving.
  const live = useDeferredValue(state);

  const activeRules = useMemo<WhatIfRules>(
    () => ({
      maxDailyLossUsd: live.maxDailyLoss,
      dailyProfitCapUsd: live.dailyProfitCap,
      maxTradesPerDay: live.maxTrades,
      stopAfterConsecutiveLosses: live.consecLoss,
      minWaitAfterLossMinutes: live.cooldownMins,
      enforceDailyLimit: true,
    }),
    [live],
  );

  const replay = useMemo(
    () => whatIfReplay(entries, activeRules, startingEquity),
    [entries, activeRules, startingEquity],
  );

  const matrix = useMemo(
    () => computeStopTargetMatrix(entries, stopLevels, targetLevels, true),
    [entries, stopLevels, targetLevels],
  );

  const riskLadder = useMemo(() => {
    if (
      !challenge ||
      challenge.accountKind !== "evaluation" ||
      challenge.startingBalance == null ||
      challenge.startingBalance <= 0 ||
      challenge.targetBalance == null ||
      challenge.targetBalance <= challenge.startingBalance ||
      challenge.maxDrawdown == null ||
      challenge.maxDrawdown <= 0
    ) {
      return { status: "no_eval" as const };
    }

    const decided = entries.filter((e) => e.pnl !== 0);
    const wins = decided.filter((e) => e.pnl > 0);
    const losses = decided.filter((e) => e.pnl < 0);
    if (decided.length < 5 || wins.length === 0 || losses.length === 0) {
      return { status: "insufficient" as const, challengeName: challenge.name };
    }

    const winRate = wins.length / decided.length;
    const meanLossUsd = losses.reduce((s, e) => s + Math.abs(e.pnl), 0) / losses.length;
    const meanWinUsd = wins.reduce((s, e) => s + e.pnl, 0) / wins.length;
    const avgWinR = meanLossUsd > 0 ? meanWinUsd / meanLossUsd : 1;
    const uniqueDays = Math.max(1, new Set(entries.map((e) => e.date)).size);
    const tradesPerDay = Math.max(1, Math.min(10, Math.round(entries.length / uniqueDays)));

    const targetUsd = challenge.targetBalance - challenge.startingBalance;
    const maxDrawdownUsd = challenge.maxDrawdown;
    const drawdownMode =
      challenge.drawdownMode === "static"
        ? ("static" as const)
        : challenge.trailingBasis === "eod"
          ? ("eod" as const)
          : ("intraday" as const);
    const lockProfitUsd =
      challenge.lockLevelDelta != null ? maxDrawdownUsd + challenge.lockLevelDelta : null;
    const dailyLossLimitUsd = challenge.dailyLossLimit ?? null;

    const rungs = RISK_LADDER.map((riskUsd) => {
      const mc = runMonteCarlo({
        targetUsd,
        maxDrawdownUsd,
        drawdownMode,
        lockProfitUsd,
        dailyLossLimitUsd,
        winRate,
        avgWinR,
        avgLossR: 1,
        riskPerTradeUsd: riskUsd,
        tradesPerDay,
        runs: 500,
        maxDays: 60,
        seed: 42,
      });
      return {
        riskUsd,
        passRatePct: mc.passRatePct,
        failRatePct: mc.failRatePct,
        medianDaysToPass: mc.medianDaysToPass,
      };
    });

    return {
      status: "ready" as const,
      challengeName: challenge.name,
      winRatePct: Math.round(winRate * 100),
      avgWinR: Math.round(avgWinR * 10) / 10,
      tradesPerDay,
      rungs,
    };
  }, [challenge, entries]);

  const { replayedPoints, baselinePoints } = useMemo(() => {
    if (unit === "currency") {
      const toPoints = (src: typeof replay.baseline): CurvePoint[] =>
        src.length === 0
          ? []
          : [
              { date: src[0]!.date, equity: startingEquity, pnl: 0, kind: "start" },
              ...src.map((p) => ({ date: p.date, equity: p.equity, pnl: p.pnl, kind: "day" as const })),
            ];
      return {
        replayedPoints: toPoints(replay.replayed),
        baselinePoints: toPoints(replay.baseline),
      };
    }

    return {
      replayedPoints: buildRCurve(replay.keptEntries),
      baselinePoints: buildRCurve(entries),
    };
  }, [unit, replay, startingEquity, entries]);

  const delta = unit === "r" ? replay.deltaR : replay.deltaUsd;
  const replayedTotal = unit === "r" ? replay.replayedTotalR : replay.replayedTotalUsd;
  const tone: CurveTone =
    replayedPoints.length < 2
      ? "neutral"
      : replayedTotal > 0
        ? "profit"
        : replayedTotal < 0
          ? "loss"
          : "neutral";

  const anyActive =
    live.maxDailyLoss !== null ||
    live.dailyProfitCap !== null ||
    live.maxTrades !== null ||
    live.consecLoss !== null ||
    live.cooldownMins !== null;
  const stateActive =
    state.maxDailyLoss !== null ||
    state.dailyProfitCap !== null ||
    state.maxTrades !== null ||
    state.consecLoss !== null ||
    state.cooldownMins !== null;

  const replayedPeak = useMemo(() => {
    if (replayedPoints.length === 0) return startingEquity;
    return replayedPoints.reduce((hi, p) => Math.max(hi, p.equity), -Infinity);
  }, [replayedPoints, startingEquity]);

  const baselinePeak = useMemo(() => {
    if (baselinePoints.length === 0) return startingEquity;
    return baselinePoints.reduce((hi, p) => Math.max(hi, p.equity), -Infinity);
  }, [baselinePoints, startingEquity]);

  const peakDelta = replayedPeak - baselinePeak;

  // Stable on purpose: sliders must NOT remount the curve (that replayed the draw-in on every release).
  const rangeKey = `whatif:${unit}:${entries.length}`;
  const [impactMode, setImpactMode] = useState<"compare" | "delta">("compare");

  const sessionImpact = useMemo(() => {
    const skippedSet = new Set(replay.skippedTradeIds);
    const cappedSet = new Set(replay.cappedTradeIds);
    const actualByDay = new Map<string, number>();
    const skippedByDay = new Map<string, number>();
    const cappedByDay = new Map<string, number>();

    for (const e of entries) {
      actualByDay.set(e.date, (actualByDay.get(e.date) ?? 0) + e.pnl);
      if (skippedSet.has(e.id)) skippedByDay.set(e.date, (skippedByDay.get(e.date) ?? 0) + 1);
      if (cappedSet.has(e.id)) cappedByDay.set(e.date, (cappedByDay.get(e.date) ?? 0) + 1);
    }

    const replayedByDay = new Map<string, number>();
    for (const p of replay.replayed) {
      replayedByDay.set(p.date, p.pnl);
    }

    const dates = [...actualByDay.keys()].sort((a, b) => a.localeCompare(b));
    let savedUsd = 0;
    let trimmedUsd = 0;
    let changedDays = 0;

    const rows: SessionImpactRow[] = dates.map((date) => {
      const actual = actualByDay.get(date) ?? 0;
      const replayed = replayedByDay.get(date) ?? 0;
      const deltaUsd = Math.round((replayed - actual) * 100) / 100;
      const skipped = skippedByDay.get(date) ?? 0;
      const capped = cappedByDay.get(date) ?? 0;
      if (deltaUsd > 0.005) {
        savedUsd += deltaUsd;
        changedDays += 1;
      } else if (deltaUsd < -0.005) {
        trimmedUsd += Math.abs(deltaUsd);
        changedDays += 1;
      } else if (skipped > 0 || capped > 0) {
        changedDays += 1;
      }
      return { date, actual, replayed, delta: deltaUsd, skipped, capped };
    });

    return { rows, savedUsd, trimmedUsd, changedDays };
  }, [entries, replay]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Dual-curve comparison panel */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-8"
        aria-label="What-if replay curve"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              {anyActive ? "Final result · Replayed" : "Final result · Actual"}
            </p>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
              <p className="kpi tabular text-[32px] text-ink sm:text-[38px]">
                {unit === "r" ? (
                  <LiveNumber value={replayedTotal} format={fmtR} />
                ) : (
                  <LiveNumber
                    value={startingEquity + replay.replayedTotalUsd}
                    format={(v) => formatMoney(v, currency, { decimals: 0 })}
                  />
                )}
              </p>
              <span
                className={cn(
                  "num rounded-full px-2.5 py-0.5 text-[12px]",
                  delta > 0
                    ? "bg-profit/12 text-profit"
                    : delta < 0
                      ? "bg-loss/12 text-loss"
                      : "bg-well text-muted",
                )}
              >
                <LiveNumber
                  value={delta}
                  format={(v) => (unit === "r" ? fmtR(v) : formatSignedMoney(v, currency))}
                />
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 pt-1 text-[11.5px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  tone === "profit" ? "bg-profit" : tone === "loss" ? "bg-loss" : "bg-muted",
                )}
              />
              {anyActive ? "Replayed" : "Actual"}
            </span>
            {anyActive && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-muted" />
                Actual
              </span>
            )}
          </div>
        </div>

        <div className="px-2 pb-3 pt-2 sm:px-4">
          <EquityCurve
            points={replayedPoints}
            comparisonPoints={anyActive ? baselinePoints : undefined}
            currency={currency}
            unit={unit}
            tone={tone}
            baselineLabel={unit === "r" ? "0.0R" : "Start"}
            emptyLabel="Adjust rules to keep at least two trading days."
            rangeKey={rangeKey}
          />
        </div>

        <dl className="mt-auto grid grid-cols-2 gap-px border-t border-line-soft bg-line-soft sm:grid-cols-4">
          <div className="bg-surface px-4 py-3.5 sm:px-5">
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
              {anyActive ? "Final result" : "Actual"}
            </dt>
            <dd
              className={cn(
                "num mt-1 text-[14px]",
                replayedTotal > 0 ? "text-profit" : replayedTotal < 0 ? "text-loss" : "text-ink",
              )}
            >
              <LiveNumber
                value={unit === "r" ? replayedTotal : replay.replayedTotalUsd}
                format={(v) => (unit === "r" ? fmtR(v) : formatSignedMoney(v, currency))}
              />
            </dd>
            {anyActive && (
              <dd className="num mt-0.5 text-[11px] text-faint">
                vs {unit === "r" ? fmtR(replay.baselineTotalR) : formatSignedMoney(replay.baselineTotalUsd, currency)} actual
              </dd>
            )}
          </div>
          <div className="bg-surface px-4 py-3.5 sm:px-5">
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
              {anyActive ? "Replayed peak" : "Actual peak"}
            </dt>
            <dd className="num mt-1 text-[14px] text-ink">
              {unit === "r"
                ? fmtR(replayedPeak)
                : formatMoney(replayedPeak, currency, { decimals: 0 })}
              {anyActive && Math.abs(peakDelta) > 0.005 && (
                <span className={cn("ml-1.5 text-[11px]", peakDelta > 0 ? "text-profit" : "text-loss")}>
                  ({unit === "r" ? fmtR(peakDelta) : formatSignedMoney(peakDelta, currency, { compact: true })})
                </span>
              )}
            </dd>
            {anyActive && (
              <dd className="num mt-0.5 text-[11px] text-faint">
                vs {unit === "r" ? fmtR(baselinePeak) : formatMoney(baselinePeak, currency, { decimals: 0 })} actual
              </dd>
            )}
          </div>
          <div className="bg-surface px-4 py-3.5 sm:px-5">
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">Net delta</dt>
            <dd
              className={cn(
                "num mt-1 text-[14px]",
                delta > 0 ? "text-profit" : delta < 0 ? "text-loss" : "text-muted",
              )}
            >
              <LiveNumber
                value={delta}
                format={(v) => (unit === "r" ? fmtR(v) : formatSignedMoney(v, currency))}
              />
            </dd>
          </div>
          <div className="bg-surface px-4 py-3.5 sm:px-5">
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">Affected trades</dt>
            <dd className="num mt-1 text-[14px] text-ink">
              {replay.skippedTradeIds.length + replay.cappedTradeIds.length}
              <span className="ml-1 text-[11.5px] font-normal text-faint">/ {entries.length}</span>
            </dd>
          </div>
        </dl>
      </motion.section>

      {/* Rule sliders */}
      <motion.aside
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.05, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-4"
        aria-label="Discipline rules"
      >
        <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Rules</p>
          {stateActive ? (
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                setState(DEFAULT_RULES);
              }}
              className="text-[12px] font-medium text-gold transition-colors hover:text-gold-deep"
            >
              Reset
            </button>
          ) : (
            <span className="text-[11px] text-faint">Slide to simulate</span>
          )}
        </div>

        <div className="divide-y divide-line-soft">
          <RuleSliderRow
            label="Max daily loss"
            value={state.maxDailyLoss}
            min={1}
            max={lossSliderMax}
            step={lossSliderStep}
            neutral="max"
            observedMax={maxDayLoss > 0 ? maxDayLoss : undefined}
            unitPrefix={sym}
            onChange={(v) => setState((s) => ({ ...s, maxDailyLoss: v }))}
          />
          <RuleSliderRow
            label="Daily profit cap"
            value={state.dailyProfitCap}
            min={1}
            max={profitSliderMax}
            step={profitSliderStep}
            neutral="max"
            observedMax={maxDayProfit > 0 ? maxDayProfit : undefined}
            unitPrefix={sym}
            onChange={(v) => setState((s) => ({ ...s, dailyProfitCap: v }))}
          />
          <RuleSliderRow
            label="Max trades / day"
            value={state.maxTrades}
            min={1}
            max={maxTradesLimit}
            step={1}
            neutral="max"
            onChange={(v) => setState((s) => ({ ...s, maxTrades: v }))}
          />
          <RuleSliderRow
            label="Consecutive losses"
            value={state.consecLoss}
            min={1}
            max={maxConsecLimit + 1} /* top step = never reached, so the rule has no effect there */
            step={1}
            neutral="max"
            unitSuffix="L"
            onChange={(v) => setState((s) => ({ ...s, consecLoss: v }))}
          />
          <RuleSliderRow
            label="Post-loss cooldown"
            value={state.cooldownMins}
            min={1}
            max={180}
            step={5}
            neutral="min"
            unitSuffix="m"
            onChange={(v) => setState((s) => ({ ...s, cooldownMins: v }))}
          />
        </div>
        {(state.maxTrades !== null || state.consecLoss !== null || state.cooldownMins !== null) &&
          !hasMultiTradeDay &&
          replay.skippedTradeIds.length === 0 &&
          entries.length > 0 && (
            <p className="border-t border-line-soft px-5 py-2.5 text-[11px] text-faint">
              Trade count, streak &amp; cooldown skip 2nd+ trades on multi-trade days (current data has 1 trade/day).
            </p>
          )}
      </motion.aside>

      {/* Session-by-session rule impact breakdown */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.06, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="What the rules changed each day"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Session breakdown
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              What the rules changed each day
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-4 text-[12px]">
              <span className="num text-muted">
                Saved{" "}
                <strong className={cn("font-semibold", sessionImpact.savedUsd > 0 ? "text-profit" : "text-ink")}>
                  {formatSignedMoney(sessionImpact.savedUsd, currency)}
                </strong>
              </span>
              <span className="num text-muted">
                Trimmed{" "}
                <strong className={cn("font-semibold", sessionImpact.trimmedUsd > 0 ? "text-loss" : "text-ink")}>
                  {sessionImpact.trimmedUsd > 0 ? `−${formatMoney(sessionImpact.trimmedUsd, currency)}` : formatMoney(0, currency)}
                </strong>
              </span>
              <span className="num text-muted">
                Changed{" "}
                <strong className={cn("font-semibold", sessionImpact.changedDays > 0 ? "text-gold" : "text-ink")}>
                  {sessionImpact.changedDays}/{sessionImpact.rows.length}
                </strong>
              </span>
            </div>

            <div className="inline-flex rounded-full border border-line bg-well p-0.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setImpactMode("compare");
                }}
                className={cn(
                  "rounded-full px-3 py-1 font-medium transition-colors",
                  impactMode === "compare"
                    ? "bg-gold-strong text-on-gold shadow-xs"
                    : "text-muted hover:text-ink",
                )}
              >
                Actual vs Replayed
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setImpactMode("delta");
                }}
                className={cn(
                  "rounded-full px-3 py-1 font-medium transition-colors",
                  impactMode === "delta"
                    ? "bg-gold-strong text-on-gold shadow-xs"
                    : "text-muted hover:text-ink",
                )}
              >
                Rule delta
              </button>
            </div>
          </div>
        </div>

        {sessionImpact.rows.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            Log trades to inspect how rules reshape each trading day.
          </div>
        ) : (
          <div className="px-4 pb-4 pt-3 sm:px-5">
            {impactMode === "compare" && (
              <div className="mb-2 flex items-center justify-end gap-4 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-muted/40" />
                  Actual
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-profit" />
                  Replayed win
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-loss" />
                  Replayed loss
                </span>
              </div>
            )}
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={sessionImpact.rows}
                  margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                  barCategoryGap="24%"
                  barGap={2}
                >
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => d.slice(5)}
                    tick={{ fill: "var(--faint)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                    axisLine={{ stroke: "var(--line)" }}
                    tickLine={false}
                    minTickGap={26}
                  />
                  <YAxis
                    tickFormatter={(v: number) =>
                      formatSignedMoney(v, currency, { compact: true }).replace("+", "")
                    }
                    tick={{ fill: "var(--faint)", fontSize: 10, fontFamily: "var(--font-mono)" }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <ReferenceLine y={0} stroke="var(--line-strong)" strokeDasharray="2 4" />
                  <Tooltip
                    content={<SessionImpactTooltip currency={currency} />}
                    cursor={{ fill: "color-mix(in srgb, var(--muted) 8%, transparent)" }}
                  />
                  {impactMode === "compare" ? (
                    <>
                      <Bar
                        dataKey="actual"
                        fill="var(--muted)"
                        fillOpacity={0.32}
                        radius={[3, 3, 0, 0]}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="replayed"
                        radius={[3, 3, 0, 0]}
                        isAnimationActive={false}
                      >
                        {sessionImpact.rows.map((row) => (
                          <Cell
                            key={row.date}
                            fill={
                              row.replayed > 0
                                ? "var(--profit)"
                                : row.replayed < 0
                                  ? "var(--loss)"
                                  : "var(--line-strong)"
                            }
                            fillOpacity={Math.abs(row.delta) > 0.005 ? 0.92 : 0.72}
                          />
                        ))}
                      </Bar>
                    </>
                  ) : (
                    <Bar
                      dataKey="delta"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={false}
                    >
                      {sessionImpact.rows.map((row) => (
                        <Cell
                          key={row.date}
                          fill={
                            row.delta > 0.005
                              ? "var(--profit)"
                              : row.delta < -0.005
                                ? "var(--loss)"
                                : "var(--line-strong)"
                          }
                          fillOpacity={Math.abs(row.delta) > 0.005 ? 0.9 : 0.35}
                        />
                      ))}
                    </Bar>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </motion.section>

      {/* 5x5 Stop-Loss x Profit-Target Matrix */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="When should you stop for the day"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Stop × Target
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              When should you stop for the day?
            </h2>
          </div>
          <span className="num text-[12px] text-muted">
            {entries.length === 0
              ? "—"
              : matrix.bestCell
                ? `Best ${matrix.bestCell.stopUsd != null ? `−${sym}${matrix.bestCell.stopUsd}` : "Never"} / ${matrix.bestCell.targetUsd != null ? `+${sym}${matrix.bestCell.targetUsd}` : "Never"} · ${formatSignedMoney(matrix.bestCell.deltaUsd, currency, { compact: true })}`
                : "No improvement over actual"}
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            Log trades to simulate daily stop and profit-target combinations.
          </div>
        ) : (
          <div className="overflow-x-auto p-5">
            <div className="min-w-[540px] space-y-2">
              {/* Target column headers */}
              <div className="grid grid-cols-[88px_repeat(5,minmax(0,1fr))] items-center gap-2 text-[11px] font-medium text-faint">
                <span className="px-1">Stop ↓ / Up →</span>
                {matrix.targetLevels.map((t, i) => (
                  <span key={i} className="num text-center">
                    {t == null ? "Never" : `+${sym}${t}`}
                  </span>
                ))}
              </div>

              {/* 5x5 matrix rows */}
              {matrix.rows.map((row, rIdx) => {
                const stopVal = matrix.stopLevels[rIdx];
                return (
                  <div
                    key={rIdx}
                    className="grid grid-cols-[88px_repeat(5,minmax(0,1fr))] items-stretch gap-2"
                  >
                    <div className="num flex items-center px-1 text-[11.5px] font-medium text-muted">
                      {stopVal == null ? "Never" : `−${sym}${stopVal}`}
                    </div>

                    {row.map((cell, cIdx) => {
                      const stopMatch = state.maxDailyLoss === cell.stopUsd;
                      const targetMatch = state.dailyProfitCap === cell.targetUsd;
                      const isSelected = stopMatch && targetMatch;

                      return (
                        <button
                          key={`${rIdx}-${cIdx}`}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            haptic.selection();
                            setState((s) => ({
                              ...s,
                              maxDailyLoss: cell.stopUsd,
                              dailyProfitCap: cell.targetUsd,
                            }));
                          }}
                          className={cn(
                            "flex min-h-[54px] flex-col items-center justify-center rounded-[12px] border px-2 py-1.5 text-center transition-colors",
                            isSelected && cell.isBest
                              ? "border-gold-strong bg-gold/[0.12] ring-1 ring-gold/40"
                              : isSelected
                                ? "border-ink bg-raised ring-1 ring-ink/25"
                                : cell.isBest
                                  ? "border-gold/55 bg-gold/[0.07] hover:border-gold"
                                  : "border-line-soft bg-canvas/50 hover:border-line-strong hover:bg-well",
                          )}
                        >
                          <span
                            className={cn(
                              "num text-[12.5px] font-medium leading-tight",
                              cell.deltaUsd > 0
                                ? "text-profit"
                                : cell.deltaUsd < 0
                                  ? "text-loss"
                                  : "text-muted",
                            )}
                          >
                            {cell.deltaUsd === 0
                              ? formatMoney(0, currency)
                              : formatSignedMoney(cell.deltaUsd, currency, { compact: true })}
                          </span>
                          <span
                            className={cn(
                              "num mt-0.5 text-[10px] leading-none",
                              cell.isBest
                                ? "font-semibold text-gold"
                                : isSelected
                                  ? "font-medium text-ink"
                                  : "text-faint",
                            )}
                          >
                            {cell.isBest
                              ? isSelected
                                ? "Best · Active"
                                : "Best"
                              : isSelected
                                ? "Active"
                                : formatMoney(cell.replayedTotalUsd, currency, { compact: true })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </motion.section>

      {/* Pass odds by risk size */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.1, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="Pass odds by risk size"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Risk ladder
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Pass odds by risk size
            </h2>
          </div>
          <div className="flex items-center gap-3 text-[12px]">
            {riskLadder.status === "ready" && (
              <span className="num text-muted">
                {riskLadder.challengeName} · {riskLadder.winRatePct}% win · {riskLadder.avgWinR}R · {riskLadder.tradesPerDay}/day
              </span>
            )}
            <Link
              href="/lab"
              className="font-medium text-muted transition-colors hover:text-ink"
            >
              Lab ›
            </Link>
          </div>
        </div>

        {riskLadder.status === "no_eval" ? (
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
              No active eval
            </p>
            <p className="mt-1 text-[13px] text-muted">
              <Link href="/lab" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
                Set up an evaluation in Lab
              </Link>
            </p>
          </div>
        ) : riskLadder.status === "insufficient" ? (
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
              Need 5+ trades
            </p>
            <p className="mt-1 text-[13px] text-muted">
              {riskLadder.challengeName} · log wins &amp; losses to simulate pass odds.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {riskLadder.rungs.map((rung) => (
              <div
                key={rung.riskUsd}
                className="grid grid-cols-[72px_minmax(0,1fr)_56px_72px_56px] items-center gap-3 px-5 py-3.5 text-[13px]"
              >
                <span className="num font-medium text-ink">
                  {formatMoney(rung.riskUsd, currency, { compact: true })}
                </span>
                <div className="h-2 overflow-hidden rounded-full bg-line-soft">
                  <motion.div
                    initial={reduce ? false : { width: 0 }}
                    animate={{ width: `${rung.passRatePct}%` }}
                    transition={{ duration: 0.4, ease: IOS_EASE }}
                    className={cn(
                      "h-full rounded-full",
                      rung.passRatePct >= 60
                        ? "bg-profit"
                        : rung.passRatePct >= 35
                          ? "bg-gold-strong"
                          : "bg-loss",
                    )}
                  />
                </div>
                <span className="num text-right font-medium text-ink">
                  {rung.passRatePct}%
                </span>
                <span className="num text-right text-[11.5px] text-faint">
                  {rung.failRatePct}% fail
                </span>
                <span className="num text-right text-[11.5px] text-muted">
                  {rung.medianDaysToPass != null ? `~${rung.medianDaysToPass}d` : "—"}
                </span>
              </div>
            ))}
          </div>
        )}
      </motion.section>
    </div>
  );
}

function SessionImpactTooltip({
  active,
  payload,
  currency,
}: TooltipProps<number, string> & { currency: CurrencyCode }) {
  const row = payload?.[0]?.payload as SessionImpactRow | undefined;
  if (!active || !row) return null;
  const actions: string[] = [];
  if (row.skipped > 0) actions.push(`${row.skipped} skipped`);
  if (row.capped > 0) actions.push(`${row.capped} capped`);

  return (
    <div className="rounded-xl border border-line-strong bg-overlay/95 px-3 py-2 shadow-xl backdrop-blur">
      <p className="text-[11px] font-medium text-muted">{formatDateMedium(row.date)}</p>
      <div className="mt-1 space-y-0.5 text-[12px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-faint">Actual</span>
          <span className="num text-ink">{formatSignedMoney(row.actual, currency)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-faint">Replayed</span>
          <span
            className={cn(
              "num font-medium",
              row.replayed > 0 ? "text-profit" : row.replayed < 0 ? "text-loss" : "text-muted",
            )}
          >
            {formatSignedMoney(row.replayed, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line-soft pt-1">
          <span className="text-faint">Impact</span>
          <span
            className={cn(
              "num font-semibold",
              row.delta > 0.005 ? "text-profit" : row.delta < -0.005 ? "text-loss" : "text-muted",
            )}
          >
            {row.delta === 0 ? formatMoney(0, currency) : formatSignedMoney(row.delta, currency)}
          </span>
        </div>
      </div>
      {actions.length > 0 && (
        <p className="mt-1 text-[10.5px] font-medium text-gold">{actions.join(" · ")}</p>
      )}
    </div>
  );
}

interface SessionImpactRow {
  date: string;
  actual: number;
  replayed: number;
  delta: number;
  skipped: number;
  capped: number;
}

/* ------------------------------------------------------------------ */
/*  Live number — springs smoothly to each new value (Apple-style)     */
/* ------------------------------------------------------------------ */

function LiveNumber({ value, format }: { value: number; format: (v: number) => string }) {
  const reduce = useReducedMotion();
  const target = useMotionValue(value);
  const spring = useSpring(target, { stiffness: 320, damping: 36, mass: 0.6, restDelta: 0.001 });
  const [shown, setShown] = useState(value);

  useMotionValueEvent(spring, "change", (v) => setShown(v));

  useEffect(() => {
    if (reduce) {
      target.jump(value);
      spring.jump(value);
      setShown(value);
    } else {
      target.set(value);
    }
  }, [value, reduce, target, spring]);

  return <>{format(shown)}</>;
}

/* ------------------------------------------------------------------ */
/*  Apple-style golden rule slider                                     */
/*  - one draggable gold slider, no on/off toggle, no "Off" label      */
/*  - the neutral end of the track simply means "rule has no effect"   */
/*  - spring-driven fill + thumb, track thickens while pressed         */
/*  - rule changes stream live on every step while dragging            */
/* ------------------------------------------------------------------ */

const THUMB = 26; // px
const INSET = THUMB / 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function RuleSliderRow({
  label,
  value,
  min,
  max,
  step,
  neutral,
  observedMax,
  unitPrefix,
  unitSuffix,
  onChange,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  step: number;
  /** Track end where the rule has no effect: "max" for upper limits, "min" for cooldown. */
  neutral: "min" | "max";
  /** Largest observed single-day P&L excursion; values above this match Actual. */
  observedMax?: number;
  unitPrefix?: string;
  unitSuffix?: string;
  onChange: (v: number | null) => void;
}) {
  const reduce = useReducedMotion();
  const railRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastEmitRef = useRef<number | null>(value);
  const snappedRef = useRef<number>(0);
  const [dragging, setDragging] = useState(false);

  const lo = neutral === "min" ? 0 : min;
  const hi = Math.max(lo + step, max);
  const neutralValue = neutral === "max" ? hi : lo;
  const shown = value ?? neutralValue;
  const pctOf = (v: number) => ((clamp(v, lo, hi) - lo) / (hi - lo)) * 100;

  // pos = where the finger is (continuous). smooth = spring-eased version drawn on screen.
  const pos = useMotionValue(pctOf(shown));
  const smooth = useSpring(pos, { stiffness: 760, damping: 48, mass: 0.5 });
  const x = reduce ? pos : smooth;
  const fillWidth = useTransform(x, (v) => `calc(${v}% + ${INSET}px)`);
  const thumbLeft = useTransform(x, (v) => `${v}%`);

  // External changes (Reset, matrix cell click) glide the thumb to its new place.
  useEffect(() => {
    if (!draggingRef.current) pos.set(pctOf(shown));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, lo, hi]);

  const toRule = (snapped: number): number | null => {
    if (neutral === "max" && snapped >= hi) return null;
    if (neutral === "min" && snapped <= 0) return null;
    return clamp(snapped, Math.max(lo, min), hi);
  };

  const read = (clientX: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return { ratio: pctOf(shown) / 100, snapped: shown };
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const raw = lo + ratio * (hi - lo);
    return { ratio, snapped: clamp(Math.round(raw / step) * step, lo, hi) };
  };

  const apply = (clientX: number) => {
    const { ratio, snapped } = read(clientX);
    snappedRef.current = snapped;
    pos.set(ratio * 100); // thumb follows the finger fluidly
    const next = toRule(snapped);
    if (next !== lastEmitRef.current) {
      lastEmitRef.current = next;
      haptic.selection();
      onChange(next); // live: curve + numbers update on every step
    }
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    pos.set(pctOf(snappedRef.current)); // settle onto the snapped step with a spring
  };

  const readout = `${unitPrefix ?? ""}${shown.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unitSuffix ?? ""}`;

  return (
    <div className="space-y-1.5 px-5 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13.5px] font-medium text-ink">{label}</span>
        <span
          className={cn(
            "num text-[13px] font-semibold tabular-nums transition-colors duration-200",
            dragging ? "text-gold" : "text-muted",
          )}
        >
          {readout}
        </span>
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} slider`}
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={shown}
        aria-valuetext={readout}
        style={{ touchAction: "none", paddingInline: INSET }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          lastEmitRef.current = value;
          setDragging(true);
          apply(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) apply(e.clientX);
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          endDrag();
        }}
        onPointerCancel={endDrag}
        onKeyDown={(e) => {
          const big = step * 10;
          let next: number;
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = shown - step;
          else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = shown + step;
          else if (e.key === "PageDown") next = shown - big;
          else if (e.key === "PageUp") next = shown + big;
          else if (e.key === "Home") next = lo;
          else if (e.key === "End") next = hi;
          else return;
          e.preventDefault();
          const snapped = clamp(next, lo, hi);
          const rule = toRule(snapped);
          if (rule !== value) {
            haptic.selection();
            onChange(rule);
          }
        }}
        className="group relative flex h-9 cursor-grab select-none items-center rounded-full outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-gold/40"
      >
        {/* rail = the span the thumb centre travels along */}
        <div ref={railRef} className="relative h-full w-full">
          {/* track (spans full width incl. thumb inset) */}
          <motion.div
            aria-hidden="true"
            className="gold-slider-track pointer-events-none absolute top-1/2 rounded-full"
            style={{ left: -INSET, right: -INSET, y: "-50%" }}
            initial={false}
            animate={{ height: dragging ? 12 : 6 }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
          />

          {/* gold fill — sibling of the track so its % width is measured against the rail,
              ending exactly under the thumb centre */}
          <motion.div
            aria-hidden="true"
            className="gold-slider-fill pointer-events-none absolute top-1/2 rounded-full"
            style={{ left: -INSET, width: fillWidth, y: "-50%" }}
            initial={false}
            animate={{ height: dragging ? 12 : 6 }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
          />

          {/* subtle tick marking the largest observed single-day P&L */}
          {observedMax != null && observedMax > lo && observedMax < hi && (
            <span
              aria-hidden="true"
              title={`Observed max day: ${unitPrefix ?? ""}${Math.round(observedMax).toLocaleString("en-US")}${unitSuffix ?? ""}`}
              className="pointer-events-none absolute top-1/2 h-3.5 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/35"
              style={{ left: `${pctOf(observedMax)}%` }}
            />
          )}

          {/* thumb */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: thumbLeft, width: THUMB, height: THUMB }}
          >
            <motion.div
              className="gold-slider-thumb h-full w-full rounded-full"
              data-dragging={dragging}
              initial={false}
              animate={{ scale: dragging ? 1.14 : 1 }}
              whileHover={reduce ? undefined : { scale: dragging ? 1.14 : 1.06 }}
              transition={{ type: "spring", stiffness: 560, damping: 30 }}
            />
          </motion.div>
        </div>
      </div>
      {value !== null && observedMax != null && observedMax > 0 && value > observedMax && (
        <p className="num text-[10.5px] text-faint">
          Above observed max day ({unitPrefix ?? ""}
          {Math.round(observedMax).toLocaleString("en-US")}
          {unitSuffix ?? ""}) · matches actual
        </p>
      )}
    </div>
  );
}

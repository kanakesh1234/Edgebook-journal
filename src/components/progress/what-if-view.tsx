"use client";

import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import type {
  Challenge,
  CurrencyCode,
  DisciplineRulesConfig,
  JournalEntry,
  RuleSet,
} from "@/lib/types";
import type { StatUnit } from "@/lib/stats";
import { sortEntriesChronologically } from "@/lib/stats-behaviour";
import {
  analyzeStopForDay,
  bootstrapDeltaConfidence,
  computeStopTargetMatrix,
  findBestTestedRules,
  simulateEmpiricalRiskLadder,
  whatIfReplay,
  type ConfidenceVerdict,
  type DailyComparisonPoint,
  type StopTargetMatrix,
  type WhatIfRules,
} from "@/lib/review/what-if";
import { monteCarloRulesFromChallenge } from "@/lib/lab/monte-carlo";
import { currencySymbol, formatDateMedium, formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import {
  CalendarDays,
  IconWrap,
  InsightChip,
  InsightHeroBadge,
  InsightHeroCard,
  InsightIconCircle,
  InsightSectionCard,
  InsightSectionHeader,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

/* ------------------------------------------------------------------ */
/*  Constants & Small Local Icons                                      */
/* ------------------------------------------------------------------ */

const RISK_LADDER = [150, 200, 250, 350, 500] as const;
const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;

type ChartRange = "1M" | "3M" | "YTD" | "All";
type PresetId = "actual" | "my_rules" | "best_tested" | "custom";

interface RuleSlot {
  enabled: boolean;
  value: number;
}

interface RuleDockState {
  maxDailyLoss: RuleSlot;
  dailyProfitCap: RuleSlot;
  maxTrades: RuleSlot;
  consecLoss: RuleSlot;
  cooldownMins: RuleSlot;
}

const DollarIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <line x1="12" x2="12" y1="2" y2="22" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </IconWrap>
);

const ClockIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </IconWrap>
);

const LayersIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m12 2 9 4.5-9 4.5-9-4.5Z" />
    <path d="m3 12 9 4.5 9-4.5" />
    <path d="m3 17.5 9 4.5 9-4.5" />
  </IconWrap>
);

const TrendIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
    <polyline points="16 7 22 7 22 13" />
  </IconWrap>
);

const GridIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <rect width="7" height="7" x="3" y="3" rx="1" />
    <rect width="7" height="7" x="14" y="3" rx="1" />
    <rect width="7" height="7" x="14" y="14" rx="1" />
    <rect width="7" height="7" x="3" y="14" rx="1" />
  </IconWrap>
);

const InfoIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </IconWrap>
);

/* ------------------------------------------------------------------ */
/*  Formatting & Domain Helpers                                        */
/* ------------------------------------------------------------------ */

function fmtR(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

function fmtPf(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(2);
}

function stepForCeiling(ceiling: number): number {
  if (ceiling <= 150) return 5;
  if (ceiling <= 500) return 10;
  if (ceiling <= 2000) return 25;
  if (ceiling <= 5000) return 50;
  return 100;
}

function buildNiceLevels(maxExcursion: number, fallback: number[]): (number | null)[] {
  if (!Number.isFinite(maxExcursion) || maxExcursion <= 0) {
    return [null, ...fallback];
  }
  const step = stepForCeiling(maxExcursion);
  const picked: number[] = [];
  for (const frac of [0.3, 0.5, 0.7, 0.9]) {
    const raw = Math.max(step, Math.round((maxExcursion * frac) / step) * step);
    const prev = picked[picked.length - 1] ?? 0;
    picked.push(raw > prev ? raw : prev + step);
  }
  return [null, ...picked];
}

function analyzeObservedBounds(entries: JournalEntry[]) {
  const byDay = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    const arr = byDay.get(e.date);
    if (arr) arr.push(e);
    else byDay.set(e.date, [e]);
  }

  let maxDayLoss = 0;
  let maxDayProfit = 0;
  let maxTradesInDay = 0;
  let maxConsecLosses = 0;

  for (const list of byDay.values()) {
    if (list.length > maxTradesInDay) maxTradesInDay = list.length;
    const sorted = sortEntriesChronologically(list);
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
  };
}

function buildInitialDock(
  lossDefault: number,
  capDefault: number,
  maxTradesDefault: number,
  consecDefault: number,
): RuleDockState {
  return {
    maxDailyLoss: { enabled: false, value: lossDefault },
    dailyProfitCap: { enabled: false, value: capDefault },
    maxTrades: { enabled: false, value: maxTradesDefault },
    consecLoss: { enabled: false, value: consecDefault },
    cooldownMins: { enabled: false, value: 15 },
  };
}

function extractMyRules(
  challenge: Challenge | null,
  disciplineRules: DisciplineRulesConfig | undefined,
  ruleSet: RuleSet | undefined,
): WhatIfRules {
  const out: WhatIfRules = {};

  const ruleDailyLoss = ruleSet?.rules.find((r) => r.id === "risk.max-daily-loss" && r.enabled);
  const ruleMaxTrades = ruleSet?.rules.find((r) => r.id === "risk.max-trades-per-day" && r.enabled);
  const ruleConsec = ruleSet?.rules.find((r) => r.id === "risk.max-consecutive-losses" && r.enabled);

  const dll =
    (disciplineRules?.maxLossPerDayAllAccounts?.enabled && disciplineRules.maxLossPerDayAllAccounts.value > 0
      ? disciplineRules.maxLossPerDayAllAccounts.value
      : null) ??
    (challenge?.dailyLossLimit != null && challenge.dailyLossLimit > 0 ? challenge.dailyLossLimit : null) ??
    (typeof ruleDailyLoss?.params?.limit === "number" && ruleDailyLoss.params.limit > 0
      ? ruleDailyLoss.params.limit
      : null);

  if (dll != null) out.maxDailyLossUsd = Math.round(dll);

  if (challenge?.dailyProfitTarget != null && challenge.dailyProfitTarget > 0) {
    out.dailyProfitCapUsd = Math.round(challenge.dailyProfitTarget);
  }

  const maxT =
    (challenge?.tradeLimit != null && challenge.tradeLimit > 0 ? challenge.tradeLimit : null) ??
    (typeof ruleMaxTrades?.params?.maxTrades === "number" && ruleMaxTrades.params.maxTrades > 0
      ? ruleMaxTrades.params.maxTrades
      : null);
  if (maxT != null) out.maxTradesPerDay = Math.round(maxT);

  const maxC =
    typeof ruleConsec?.params?.max === "number" && ruleConsec.params.max > 0
      ? ruleConsec.params.max
      : null;
  if (maxC != null) out.stopAfterConsecutiveLosses = Math.round(maxC);

  return out;
}

function rulesFromDock(dock: RuleDockState): WhatIfRules {
  return {
    maxDailyLossUsd: dock.maxDailyLoss.enabled ? dock.maxDailyLoss.value : null,
    dailyProfitCapUsd: dock.dailyProfitCap.enabled ? dock.dailyProfitCap.value : null,
    maxTradesPerDay: dock.maxTrades.enabled ? dock.maxTrades.value : null,
    stopAfterConsecutiveLosses: dock.consecLoss.enabled ? dock.consecLoss.value : null,
    minWaitAfterLossMinutes: dock.cooldownMins.enabled ? dock.cooldownMins.value : null,
  };
}

function applyWhatIfRulesToDock(rules: WhatIfRules, prev: RuleDockState): RuleDockState {
  return {
    maxDailyLoss: {
      enabled: rules.maxDailyLossUsd != null && rules.maxDailyLossUsd > 0,
      value: rules.maxDailyLossUsd ?? prev.maxDailyLoss.value,
    },
    dailyProfitCap: {
      enabled: rules.dailyProfitCapUsd != null && rules.dailyProfitCapUsd > 0,
      value: rules.dailyProfitCapUsd ?? prev.dailyProfitCap.value,
    },
    maxTrades: {
      enabled: rules.maxTradesPerDay != null && rules.maxTradesPerDay > 0,
      value: rules.maxTradesPerDay ?? prev.maxTrades.value,
    },
    consecLoss: {
      enabled: rules.stopAfterConsecutiveLosses != null && rules.stopAfterConsecutiveLosses > 0,
      value: rules.stopAfterConsecutiveLosses ?? prev.consecLoss.value,
    },
    cooldownMins: {
      enabled: rules.minWaitAfterLossMinutes != null && rules.minWaitAfterLossMinutes > 0,
      value: rules.minWaitAfterLossMinutes ?? prev.cooldownMins.value,
    },
  };
}

function filterRangeDays(days: DailyComparisonPoint[], range: ChartRange): DailyComparisonPoint[] {
  if (range === "All" || days.length === 0) return days;
  const lastDate = days[days.length - 1]!.date;
  const lastMs = Date.parse(`${lastDate}T12:00:00Z`);
  if (!Number.isFinite(lastMs)) return days;

  if (range === "YTD") {
    const yearPrefix = lastDate.slice(0, 4);
    const filtered = days.filter((d) => d.date.startsWith(yearPrefix));
    return filtered.length > 0 ? filtered : days;
  }

  const lookbackDays = range === "1M" ? 30 : 90;
  const cutoffMs = lastMs - lookbackDays * 86_400_000;
  const filtered = days.filter((d) => Date.parse(`${d.date}T12:00:00Z`) >= cutoffMs);
  return filtered.length > 0 ? filtered : days;
}

function verdictMeta(verdict: ConfidenceVerdict): { label: string; tone: InsightTone } {
  if (verdict === "proven") return { label: "Proven", tone: "gold" };
  if (verdict === "not_proven") return { label: "Not proven", tone: "neutral" };
  return { label: "Low data", tone: "neutral" };
}

/* ------------------------------------------------------------------ */
/*  Main Rule Lab View                                                 */
/* ------------------------------------------------------------------ */

export function WhatIfView({
  entries,
  unit,
  currency,
  startingEquity,
  targetEquity = 0,
  maxDrawdown = 0,
  challenge = null,
  disciplineRules,
  ruleSet,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
  startingEquity: number;
  targetEquity?: number;
  maxDrawdown?: number;
  challenge?: Challenge | null;
  disciplineRules?: DisciplineRulesConfig;
  ruleSet?: RuleSet;
}) {
  const reduce = useReducedMotion();
  const sym = currencySymbol(currency);

  const bounds = useMemo(() => analyzeObservedBounds(entries), [entries]);

  const dailyLossRef =
    challenge?.dailyLossLimit != null && challenge.dailyLossLimit > 0
      ? challenge.dailyLossLimit
      : maxDrawdown > 0
        ? Math.round(maxDrawdown * 0.4)
        : 450;

  const profitCapRef =
    challenge?.dailyProfitTarget != null && challenge.dailyProfitTarget > 0
      ? challenge.dailyProfitTarget
      : targetEquity > startingEquity
        ? Math.round((targetEquity - startingEquity) * 0.35)
        : 700;

  const lossCeiling = Math.max(bounds.maxDayLoss * 1.15, dailyLossRef, 100);
  const lossStep = stepForCeiling(lossCeiling);
  const lossMax = Math.ceil(lossCeiling / lossStep) * lossStep;
  const lossDefault = Math.max(
    lossStep,
    Math.min(lossMax, Math.round((bounds.maxDayLoss > 0 ? bounds.maxDayLoss * 0.55 : dailyLossRef) / lossStep) * lossStep),
  );

  const capCeiling = Math.max(bounds.maxDayProfit * 1.15, profitCapRef, 100);
  const capStep = stepForCeiling(capCeiling);
  const capMax = Math.ceil(capCeiling / capStep) * capStep;
  const capDefault = Math.max(
    capStep,
    Math.min(capMax, Math.round((bounds.maxDayProfit > 0 ? bounds.maxDayProfit * 0.65 : profitCapRef) / capStep) * capStep),
  );

  const maxTradesCeiling = Math.max(5, bounds.maxTradesInDay, challenge?.tradeLimit ?? 0);
  const maxConsecCeiling = Math.max(4, bounds.maxConsecLosses);

  const [dock, setDock] = useState<RuleDockState>(() =>
    buildInitialDock(lossDefault, capDefault, Math.min(2, maxTradesCeiling), Math.min(2, maxConsecCeiling)),
  );
  const [activePreset, setActivePreset] = useState<PresetId>("actual");
  const [range, setRange] = useState<ChartRange>("All");
  const [openInfo, setOpenInfo] = useState<string | null>(null);

  const challengeId = challenge?.id ?? null;
  useEffect(() => {
    setDock(
      buildInitialDock(lossDefault, capDefault, Math.min(2, maxTradesCeiling), Math.min(2, maxConsecCeiling)),
    );
    setActivePreset("actual");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challengeId]);

  const myRules = useMemo(
    () => extractMyRules(challenge, disciplineRules, ruleSet),
    [challenge, disciplineRules, ruleSet],
  );
  const hasMyRules =
    myRules.maxDailyLossUsd != null ||
    myRules.dailyProfitCapUsd != null ||
    myRules.maxTradesPerDay != null ||
    myRules.stopAfterConsecutiveLosses != null;

  const bestTested = useMemo(
    () => findBestTestedRules(entries, startingEquity),
    [entries, startingEquity],
  );

  // Instant rule replay (< 1ms) + deferred 10,000-run bootstrap for silky <100ms drag
  const activeRules = useMemo(() => rulesFromDock(dock), [dock]);
  const replay = useMemo(
    () => whatIfReplay(entries, activeRules, startingEquity),
    [entries, activeRules, startingEquity],
  );
  const deferredReplay = useDeferredValue(replay);

  const confidence = useMemo(() => {
    const deltas = deferredReplay.dailyComparison.map((d) =>
      unit === "r" ? d.deltaR : d.deltaPnl,
    );
    return bootstrapDeltaConfidence(deltas, deferredReplay.daysChanged, {
      iterations: 10000,
      seed: 20260401,
      minChangedDays: 20,
    });
  }, [deferredReplay, unit]);

  const matrix = useMemo(
    () => computeStopTargetMatrix(entries, bounds.stopLevels, bounds.targetLevels),
    [entries, bounds.stopLevels, bounds.targetLevels],
  );

  const riskLadder = useMemo(() => {
    if (!challenge) return { status: "no_eval" as const };
    const mcRules = monteCarloRulesFromChallenge(challenge);
    if (!mcRules.ok) {
      return { status: "no_eval" as const, reason: mcRules.reason };
    }
    const sim = simulateEmpiricalRiskLadder(entries, mcRules.rules, RISK_LADDER, {
      runs: 10000,
      maxDays: 60,
      seed: 42,
    });
    if (sim.rSampleCount < 5 || sim.rungs.length === 0) {
      return {
        status: "insufficient" as const,
        challengeName: challenge.name,
        assumptions: sim.assumptions,
      };
    }
    return {
      status: "ready" as const,
      challengeName: challenge.name,
      sim,
    };
  }, [challenge, entries]);

  const rangedDays = useMemo(
    () => filterRangeDays(replay.dailyComparison, range),
    [replay.dailyComparison, range],
  );

  const anyActive =
    dock.maxDailyLoss.enabled ||
    dock.dailyProfitCap.enabled ||
    dock.maxTrades.enabled ||
    dock.consecLoss.enabled ||
    dock.cooldownMins.enabled;

  const actualNet = unit === "r" ? replay.baselineTotalR : replay.baselineTotalUsd;
  const simNet = unit === "r" ? replay.replayedTotalR : replay.replayedTotalUsd;
  const deltaVal = unit === "r" ? replay.deltaR : replay.deltaUsd;
  const actualDd = unit === "r" ? replay.actualMetrics.maxDrawdownR : replay.actualMetrics.maxDrawdownUsd;
  const simDd = unit === "r" ? replay.simulatedMetrics.maxDrawdownR : replay.simulatedMetrics.maxDrawdownUsd;
  const ddImprovement = actualDd - simDd;

  const verdict = verdictMeta(
    activePreset === "best_tested"
      ? bestTested.outOfSampleConfidence.verdict
      : confidence.verdict,
  );

  const activeConfidence =
    activePreset === "best_tested" ? bestTested.outOfSampleConfidence : confidence;

  const fmtVal = (v: number) => (unit === "r" ? fmtR(v) : formatSignedMoney(v, currency));
  const fmtAbs = (v: number) =>
    unit === "r" ? `${v.toFixed(2)}R` : formatMoney(v, currency, { decimals: 0 });

  const selectPreset = (preset: PresetId) => {
    haptic.selection();
    setActivePreset(preset);
    if (preset === "actual") {
      setDock((prev) => ({
        maxDailyLoss: { ...prev.maxDailyLoss, enabled: false },
        dailyProfitCap: { ...prev.dailyProfitCap, enabled: false },
        maxTrades: { ...prev.maxTrades, enabled: false },
        consecLoss: { ...prev.consecLoss, enabled: false },
        cooldownMins: { ...prev.cooldownMins, enabled: false },
      }));
    } else if (preset === "my_rules") {
      setDock((prev) => applyWhatIfRulesToDock(myRules, prev));
    } else if (preset === "best_tested") {
      setDock((prev) => applyWhatIfRulesToDock(bestTested.rules, prev));
    }
  };

  const updateSlot = (key: keyof RuleDockState, patch: Partial<RuleSlot>) => {
    setActivePreset("custom");
    setDock((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const toggleInfo = (id: string) => {
    haptic.selection();
    setOpenInfo((curr) => (curr === id ? null : id));
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* ================================================================ */}
      {/*  1. VERDICT HERO                                                 */}
      {/* ================================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: EASE_OUT }}
        className="lg:col-span-12"
      >
        <InsightHeroCard>
          {/* Top bar: Badge + Verdict Chip | Presets + Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <InsightHeroBadge
                icon={<Sparkles className="h-3.5 w-3.5 text-[var(--tone-amber)]" />}
                label="Rule Lab"
              />
              <InsightChip tone={verdict.tone}>{verdict.label}</InsightChip>
              {activePreset === "best_tested" && (
                <InsightChip tone="violet">
                  OOS {formatSignedMoney(bestTested.outOfSampleDeltaUsd, currency, { compact: true })} ·{" "}
                  {bestTested.outOfSampleDaysChanged}d
                </InsightChip>
              )}
              <InfoTrigger
                active={openInfo === "verdict"}
                label="Confidence method"
                onClick={() => toggleInfo("verdict")}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Rule presets"
                className="inline-flex items-center rounded-full border border-line bg-[var(--inset-bg)] p-0.5"
              >
                <PresetButton
                  active={activePreset === "actual" || !anyActive}
                  onClick={() => selectPreset("actual")}
                >
                  Actual
                </PresetButton>
                <PresetButton
                  active={activePreset === "my_rules"}
                  disabled={!hasMyRules}
                  onClick={() => selectPreset("my_rules")}
                >
                  My rules
                </PresetButton>
                <PresetButton
                  active={activePreset === "best_tested"}
                  disabled={!bestTested.foundImprovement}
                  onClick={() => selectPreset("best_tested")}
                >
                  Best tested
                </PresetButton>
              </div>
              {anyActive && (
                <button
                  type="button"
                  onClick={() => selectPreset("actual")}
                  className="rounded-full border border-line bg-[var(--inset-bg)] px-3 py-1 text-[11.5px] font-medium text-muted transition-colors hover:border-gold hover:text-ink"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <InlineInfoNote open={openInfo === "verdict"} reduce={reduce}>
            {activePreset === "best_tested"
              ? `Best tested chose rules on the first ${bestTested.trainDays} days (70%) and tested them out-of-sample on the last ${bestTested.testDays} days (30%). `
              : ""}
            95% bootstrap CI ({activeConfidence.iterations.toLocaleString("en-US")} seeded whole-day resamples):{" "}
            {activeConfidence.ciLow != null && activeConfidence.ciHigh != null
              ? `${fmtVal(activeConfidence.ciLow)} to ${fmtVal(activeConfidence.ciHigh)}`
              : "—"}
            . Under 20 changed days is marked Low data; intervals crossing zero are Not proven.
          </InlineInfoNote>

          {/* Center Headline: Actual > With rules, HUGE Delta in the middle */}
          <div className="mt-5 grid grid-cols-1 items-center gap-4 border-y border-line-soft py-5 sm:grid-cols-3">
            <div className="text-left">
              <span className="disc-caps text-[10.5px] font-medium text-faint">Actual net</span>
              <p
                className={cn(
                  "num mt-1 text-[24px] font-semibold tracking-tight sm:text-[26px]",
                  actualNet > 0 ? "text-profit" : actualNet < 0 ? "text-loss" : "text-ink",
                )}
              >
                <LiveNumber value={actualNet} format={fmtVal} />
              </p>
              <p className="num mt-0.5 text-[11.5px] text-faint">
                Avg R {fmtR(replay.actualMetrics.avgR)}
              </p>
            </div>

            <div className="text-left sm:text-center">
              <span className="disc-caps text-[10.5px] font-medium text-gold">Difference</span>
              <p
                className={cn(
                  "num mt-0.5 font-display text-[36px] font-semibold leading-none tracking-[-0.03em] sm:text-[44px]",
                  deltaVal > 0.005
                    ? "text-profit"
                    : deltaVal < -0.005
                      ? "text-loss"
                      : "text-muted",
                )}
              >
                <LiveNumber value={deltaVal} format={fmtVal} />
              </p>
              <p className="num mt-1 text-[11.5px] text-faint">
                {activeConfidence.ciLow != null && activeConfidence.ciHigh != null && anyActive
                  ? `${activePreset === "best_tested" ? "OOS 95% CI" : "95% CI"} ${formatSignedMoney(activeConfidence.ciLow, currency, { compact: true })} to ${formatSignedMoney(activeConfidence.ciHigh, currency, { compact: true })}`
                  : `${replay.actualMetrics.tradeCount} trades · ${replay.actualMetrics.dayCount} days`}
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="disc-caps text-[10.5px] font-medium text-gold">With rules</span>
              <p
                className={cn(
                  "num mt-1 text-[24px] font-semibold tracking-tight sm:text-[26px]",
                  simNet > 0 ? "text-profit" : simNet < 0 ? "text-loss" : "text-ink",
                )}
              >
                <LiveNumber value={simNet} format={fmtVal} />
              </p>
              <p className="num mt-0.5 text-[11.5px] text-faint">
                Avg R {fmtR(replay.simulatedMetrics.avgR)}
              </p>
            </div>
          </div>

          {/* Four Stat Boxes */}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <VerdictStatBox
              label="Max drawdown"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              iconTone="gold"
              value={simDd > 0 ? `\u2212${fmtAbs(simDd)}` : fmtAbs(0)}
              valueTone={simDd > 0 ? "loss" : "neutral"}
              meta={
                anyActive && Math.abs(ddImprovement) > 0.5
                  ? `${ddImprovement > 0 ? "Saved" : "Added"} ${fmtAbs(Math.abs(ddImprovement))}`
                  : `Actual ${actualDd > 0 ? `\u2212${fmtAbs(actualDd)}` : fmtAbs(0)}`
              }
            />
            <VerdictStatBox
              label="Profit factor"
              icon={<TrendIcon className="h-3.5 w-3.5" />}
              iconTone="teal"
              value={fmtPf(replay.simulatedMetrics.profitFactor)}
              meta={`Actual ${fmtPf(replay.actualMetrics.profitFactor)}`}
            />
            <VerdictStatBox
              label="Trades skipped"
              icon={<LayersIcon className="h-3.5 w-3.5" />}
              iconTone="violet"
              value={String(replay.skippedTradeIds.length)}
              meta={`of ${entries.length} trades`}
            />
            <VerdictStatBox
              label="Days changed"
              icon={<CalendarDays className="h-3.5 w-3.5" />}
              iconTone="blue"
              value={String(replay.daysChanged)}
              meta={`of ${replay.actualMetrics.dayCount} days`}
            />
          </div>
        </InsightHeroCard>
      </motion.div>

      {/* ================================================================ */}
      {/*  2. EQUITY CHART + DRAWDOWN STRIP (FULL WIDTH)                   */}
      {/* ================================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, delay: 0.04, ease: EASE_OUT }}
        className="lg:col-span-12"
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<TrendIcon className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Equity & drawdown"
            right={
              <div className="flex items-center gap-2">
                <InfoTrigger
                  active={openInfo === "chart"}
                  label="Equity chart details"
                  onClick={() => toggleInfo("chart")}
                />
                <div
                  role="group"
                  aria-label="Chart range"
                  className="inline-flex rounded-full border border-line bg-[var(--inset-bg)] p-0.5"
                >
                  {(["1M", "3M", "YTD", "All"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        setRange(r);
                      }}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                        range === r
                          ? "bg-gold-strong text-on-gold"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            }
          />

          <InlineInfoNote open={openInfo === "chart"} reduce={reduce}>
            Grey dashed line is actual equity; gold line is simulated equity with active rules. The
            shaded band shows the cumulative gap, and the lower strip tracks peak-to-trough drawdown.
          </InlineInfoNote>

          <DualEquityAndDrawdownChart
            days={rangedDays}
            currency={currency}
            unit={unit}
            anyActive={anyActive}
            reduce={Boolean(reduce)}
          />
        </InsightSectionCard>
      </motion.div>

      {/* ================================================================ */}
      {/*  3. CONTROLS DOCK (FIVE EQUAL TILES)                             */}
      {/* ================================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, delay: 0.08, ease: EASE_OUT }}
        className="lg:col-span-12"
      >
        <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <RuleControlTile
            label="Daily loss"
            icon={<DollarIcon className="h-3.5 w-3.5" />}
            iconTone="gold"
            slot={dock.maxDailyLoss}
            min={lossStep}
            max={lossMax}
            step={lossStep}
            prefix={`\u2212${sym}`}
            onChange={(patch) => updateSlot("maxDailyLoss", patch)}
          />
          <RuleControlTile
            label="Profit cap"
            icon={<Target className="h-3.5 w-3.5" />}
            iconTone="teal"
            slot={dock.dailyProfitCap}
            min={capStep}
            max={capMax}
            step={capStep}
            prefix={`+${sym}`}
            onChange={(patch) => updateSlot("dailyProfitCap", patch)}
          />
          <RuleControlTile
            label="Max trades"
            icon={<LayersIcon className="h-3.5 w-3.5" />}
            iconTone="violet"
            slot={dock.maxTrades}
            min={1}
            max={maxTradesCeiling}
            step={1}
            suffix="/day"
            onChange={(patch) => updateSlot("maxTrades", patch)}
          />
          <RuleControlTile
            label="Losses in a row"
            icon={<Zap className="h-3.5 w-3.5" />}
            iconTone="blue"
            slot={dock.consecLoss}
            min={1}
            max={maxConsecCeiling}
            step={1}
            suffix="L"
            onChange={(patch) => updateSlot("consecLoss", patch)}
          />
          <RuleControlTile
            label="Cooldown"
            icon={<ClockIcon className="h-3.5 w-3.5" />}
            iconTone="gold"
            slot={dock.cooldownMins}
            min={5}
            max={120}
            step={5}
            suffix="m"
            onChange={(patch) => updateSlot("cooldownMins", patch)}
          />
        </div>
      </motion.div>

      {/* ================================================================ */}
      {/*  4. DAILY IMPACT CALENDAR BOXES                                  */}
      {/* ================================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, delay: 0.12, ease: EASE_OUT }}
        className="lg:col-span-12"
      >
        <DailyImpactCalendarCard
          days={rangedDays}
          currency={currency}
          unit={unit}
          openInfo={openInfo === "daily"}
          onToggleInfo={() => toggleInfo("daily")}
          reduce={Boolean(reduce)}
        />
      </motion.div>

      {/* ================================================================ */}
      {/*  5. STOP FOR THE DAY | RISK-SIZE TILES (EQUAL HEIGHT)            */}
      {/* ================================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, delay: 0.16, ease: EASE_OUT }}
        className="lg:col-span-7"
      >
        <StopForTheDayCard
          entries={entries}
          matrix={matrix}
          currency={currency}
          activeStop={dock.maxDailyLoss.enabled ? dock.maxDailyLoss.value : null}
          activeCap={dock.dailyProfitCap.enabled ? dock.dailyProfitCap.value : null}
          onSelectCombo={(stopUsd, targetUsd) => {
            haptic.selection();
            setActivePreset("custom");
            setDock((prev) => ({
              ...prev,
              maxDailyLoss: {
                enabled: stopUsd != null,
                value: stopUsd ?? prev.maxDailyLoss.value,
              },
              dailyProfitCap: {
                enabled: targetUsd != null,
                value: targetUsd ?? prev.dailyProfitCap.value,
              },
            }));
          }}
          openInfo={openInfo === "heatmap"}
          onToggleInfo={() => toggleInfo("heatmap")}
          reduce={Boolean(reduce)}
        />
      </motion.div>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, delay: 0.18, ease: EASE_OUT }}
        className="lg:col-span-5"
      >
        <InsightSectionCard className="flex h-full flex-col">
          <InsightSectionHeader
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            iconTone="blue"
            title="Risk size"
            right={
              <div className="flex items-center gap-2">
                <InfoTrigger
                  active={openInfo === "risk"}
                  label="Risk size simulation details"
                  onClick={() => toggleInfo("risk")}
                />
                <Link
                  href="/lab"
                  className="text-[11.5px] font-medium text-muted transition-colors hover:text-gold"
                >
                  Lab ›
                </Link>
              </div>
            }
          />

          <InlineInfoNote open={openInfo === "risk"} reduce={reduce}>
            10,000 seeded runs resampling directly from your real R-multiple outcomes and daily trade
            counts under your active evaluation&apos;s target, drawdown type, and daily limit.
          </InlineInfoNote>

          {riskLadder.status === "no_eval" ? (
            <div className="grid flex-1 place-items-center py-8 text-center">
              <div>
                <p className="text-[15px] font-semibold text-ink">No active eval</p>
                <Link
                  href="/lab"
                  className="mt-2 inline-block text-[12.5px] font-medium text-gold hover:underline"
                >
                  Configure in Lab ›
                </Link>
              </div>
            </div>
          ) : riskLadder.status === "insufficient" ? (
            <div className="grid flex-1 place-items-center py-8 text-center">
              <div>
                <p className="text-[15px] font-semibold text-ink">Need 5+ R-tracked trades</p>
                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                  {riskLadder.assumptions.map((chip) => (
                    <InsightChip key={chip} tone="neutral">
                      {chip}
                    </InsightChip>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-start gap-3">
              {/* Assumptions chips */}
              <div className="flex flex-wrap gap-1.5">
                {riskLadder.sim.assumptions.map((chip) => (
                  <InsightChip key={chip} tone="neutral" className="text-[10.5px] font-medium">
                    {chip}
                  </InsightChip>
                ))}
              </div>

              {/* Risk-size tiles with SVG Rings (zero progress bars) */}
              <div className="space-y-2">
                {riskLadder.sim.rungs.map((rung) => {
                  const passInt = Math.round(rung.passPct);
                  const failInt = Math.round(rung.failPct);
                  const openInt = Math.max(0, 100 - passInt - failInt);
                  return (
                    <div
                      key={rung.riskUsd}
                      className="disc-reveal flex items-center justify-between gap-3 rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <PassRing pct={passInt} />
                        <div>
                          <p className="num text-[14px] font-semibold text-ink">
                            {formatMoney(rung.riskUsd, currency, { decimals: 0 })}
                            <span className="ml-1 text-[11px] font-normal text-faint">/ trade</span>
                          </p>
                          <p className="num text-[11px] text-faint">
                            {rung.medianDaysToPass != null ? `~${rung.medianDaysToPass}d median` : "—"}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-right tabular-nums">
                        <div>
                          <span className="block text-[9.5px] uppercase tracking-[0.06em] text-faint">
                            Pass
                          </span>
                          <span className="num text-[12.5px] font-semibold text-gold">
                            {passInt}%
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9.5px] uppercase tracking-[0.06em] text-faint">
                            Fail
                          </span>
                          <span className="num text-[12.5px] font-semibold text-muted">
                            {failInt}%
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9.5px] uppercase tracking-[0.06em] text-faint">
                            Open
                          </span>
                          <span className="num text-[12.5px] font-medium text-faint">
                            {openInt}%
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </InsightSectionCard>
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Subcomponents                                                      */
/* ------------------------------------------------------------------ */

function PresetButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors",
        active
          ? "bg-gold-strong text-on-gold"
          : "text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
      )}
    >
      {children}
    </button>
  );
}

function InfoTrigger({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={active}
      onClick={onClick}
      className={cn(
        "grid h-6 w-6 place-items-center rounded-full border transition-colors",
        active
          ? "border-gold bg-gold/15 text-gold"
          : "border-line bg-[var(--inset-bg)] text-faint hover:border-gold hover:text-gold",
      )}
    >
      <InfoIcon className="h-3.5 w-3.5" />
    </button>
  );
}

function InlineInfoNote({
  open,
  reduce,
  children,
}: {
  open: boolean;
  reduce: boolean | null;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={reduce ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduce ? undefined : { height: 0, opacity: 0 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          className="overflow-hidden"
        >
          <p className="mb-3 mt-2 rounded-[14px] border border-gold/25 bg-gold/[0.06] px-3.5 py-2 text-[12px] leading-relaxed text-muted">
            {children}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function VerdictStatBox({
  label,
  icon,
  iconTone,
  value,
  meta,
  valueTone = "neutral",
}: {
  label: string;
  icon: ReactNode;
  iconTone: InsightTone;
  value: string;
  meta: string;
  valueTone?: "neutral" | "gold" | "profit" | "loss";
}) {
  return (
    <div className="disc-reveal flex h-full flex-col justify-between rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="disc-caps text-[10px] font-medium text-muted dark:text-faint">{label}</span>
        <InsightIconCircle tone={iconTone} size="sm">
          {icon}
        </InsightIconCircle>
      </div>
      <div className="mt-2">
        <p
          className={cn(
            "num text-[20px] font-semibold tracking-tight",
            valueTone === "gold"
              ? "text-gold"
              : valueTone === "profit"
                ? "text-profit"
                : valueTone === "loss"
                  ? "text-loss"
                  : "text-ink",
          )}
        >
          {value}
        </p>
        <p className="num mt-0.5 text-[11px] text-faint">{meta}</p>
      </div>
    </div>
  );
}

function PassRing({ pct }: { pct: number }) {
  const size = 42;
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = circ * (1 - clamped / 100);

  return (
    <div className="relative grid h-[42px] w-[42px] shrink-0 place-items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track-bg)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--gold)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="num absolute text-[10.5px] font-semibold text-ink">
        {Math.round(clamped)}%
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Dual Equity + Drawdown SVG Chart with Single Fixed Readout Line    */
/* ------------------------------------------------------------------ */

function DualEquityAndDrawdownChart({
  days,
  currency,
  unit,
  anyActive,
  reduce,
}: {
  days: DailyComparisonPoint[];
  currency: CurrencyCode;
  unit: StatUnit;
  anyActive: boolean;
  reduce: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (days.length < 2) {
    return (
      <div className="grid h-[240px] place-items-center text-[13px] text-faint">
        Log at least 2 trading days to chart equity &amp; drawdown.
      </div>
    );
  }

  // Rebase cumulative R if unit === "r", else use daily equity directly
  const series = days.map((d) => ({
    date: d.date,
    actual: unit === "r" ? d.actualR : d.actualEquity,
    sim: unit === "r" ? d.simulatedR : d.simulatedEquity,
    actualDd: d.actualDrawdown,
    simDd: d.simulatedDrawdown,
    delta: unit === "r" ? d.deltaR : d.deltaPnl,
    skipped: d.skippedTrades,
  }));

  if (unit === "r") {
    let actRun = 0;
    let actPk = 0;
    let simRun = 0;
    let simPk = 0;
    for (const pt of series) {
      actRun += pt.actual;
      if (actRun > actPk) actPk = actRun;
      pt.actual = actRun;
      pt.actualDd = actRun - actPk;

      simRun += pt.sim;
      if (simRun > simPk) simPk = simRun;
      pt.sim = simRun;
      pt.simDd = simRun - simPk;
    }
  }

  const W = 1000;
  const H_EQ = 210;
  const PAD_X = 14;
  const PAD_Y = 18;

  let minY = Infinity;
  let maxY = -Infinity;
  let minDd = 0;
  for (const pt of series) {
    if (pt.actual < minY) minY = pt.actual;
    if (pt.sim < minY) minY = pt.sim;
    if (pt.actual > maxY) maxY = pt.actual;
    if (pt.sim > maxY) maxY = pt.sim;
    if (pt.actualDd < minDd) minDd = pt.actualDd;
    if (pt.simDd < minDd) minDd = pt.simDd;
  }
  if (maxY - minY < 1e-6) {
    minY -= 1;
    maxY += 1;
  }
  const ddMin = Math.min(minDd, -1);

  const xAt = (i: number) => PAD_X + (i / (series.length - 1)) * (W - PAD_X * 2);
  const yEq = (v: number) =>
    PAD_Y + ((maxY - v) / (maxY - minY)) * (H_EQ - PAD_Y * 2);

  const H_DD = 66;
  const DD_TOP = 8;
  const DD_BOT = H_DD - 10;
  const yDd = (v: number) => DD_TOP + (Math.abs(v) / Math.abs(ddMin)) * (DD_BOT - DD_TOP);

  const actualPath = series
    .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yEq(p.actual).toFixed(1)}`)
    .join(" ");
  const simPath = series
    .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yEq(p.sim).toFixed(1)}`)
    .join(" ");

  // Gap polygon between simulated and actual curves
  const gapPolygon = [
    ...series.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yEq(p.sim).toFixed(1)}`),
    ...series
      .slice()
      .reverse()
      .map((p, ri) => {
        const i = series.length - 1 - ri;
        return `L${xAt(i).toFixed(1)},${yEq(p.actual).toFixed(1)}`;
      }),
    "Z",
  ].join(" ");

  const actDdPath = series
    .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yDd(p.actualDd).toFixed(1)}`)
    .join(" ");
  const simDdPath = series
    .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yDd(p.simDd).toFixed(1)}`)
    .join(" ");
  const simDdArea = `${simDdPath} L${xAt(series.length - 1).toFixed(1)},${DD_TOP} L${xAt(0).toFixed(1)},${DD_TOP} Z`;

  const activeIdx = hoverIdx != null ? Math.min(series.length - 1, Math.max(0, hoverIdx)) : series.length - 1;
  const activePt = series[activeIdx]!;

  const handlePointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const rel = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(rel * (series.length - 1));
    setHoverIdx(idx);
  };

  const fmtEq = (v: number) =>
    unit === "r" ? fmtR(v) : formatMoney(v, currency, { decimals: 0 });
  const fmtDdVal = (v: number) =>
    v === 0
      ? unit === "r"
        ? "0.0R"
        : formatMoney(0, currency, { decimals: 0 })
      : unit === "r"
        ? fmtR(v)
        : formatSignedMoney(v, currency, { compact: true });

  const eqDeltaAtIdx = activePt.sim - activePt.actual;

  return (
    <div>
      {/* Single fixed crosshair readout line (zero floating popups) */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2 text-[12px] tabular-nums">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-ink">{formatDateMedium(activePt.date)}</span>
          <span className="inline-flex items-center gap-1.5 text-muted">
            <span className="h-1.5 w-3 border-t border-dashed border-muted" />
            Actual <strong className="num text-ink">{fmtEq(activePt.actual)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-full bg-gold" />
            Rules <strong className="num text-gold">{fmtEq(activePt.sim)}</strong>
          </span>
          <span
            className={cn(
              "num font-semibold",
              eqDeltaAtIdx > 0.005
                ? "text-profit"
                : eqDeltaAtIdx < -0.005
                  ? "text-loss"
                  : "text-faint",
            )}
          >
            {unit === "r" ? fmtR(eqDeltaAtIdx) : formatSignedMoney(eqDeltaAtIdx, currency)}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11.5px] text-faint">
          <span>
            DD{" "}
            <strong className={cn("num", activePt.simDd < 0 ? "text-loss" : "text-muted")}>
              {fmtDdVal(activePt.simDd)}
            </strong>
          </span>
          {activePt.skipped > 0 && (
            <span className="text-gold">{activePt.skipped} skipped</span>
          )}
        </div>
      </div>

      {/* Synchronized interactive SVG frame */}
      <div
        ref={containerRef}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={() => setHoverIdx(null)}
        className="select-none touch-pan-y cursor-crosshair"
      >
        {/* Upper: Equity dual curve */}
        <svg
          viewBox={`0 0 ${W} ${H_EQ}`}
          preserveAspectRatio="none"
          className="h-[200px] w-full sm:h-[230px]"
          role="img"
          aria-label="Actual versus simulated equity curve"
        >
          <defs>
            <linearGradient id="whatif-gap-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--gold)" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal grid */}
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1={PAD_X}
              x2={W - PAD_X}
              y1={PAD_Y + f * (H_EQ - PAD_Y * 2)}
              y2={PAD_Y + f * (H_EQ - PAD_Y * 2)}
              stroke="var(--line-soft)"
              strokeWidth="1"
            />
          ))}

          {/* Softly shaded gap between curves */}
          {anyActive && <path d={gapPolygon} fill="url(#whatif-gap-grad)" />}

          {/* Actual grey curve */}
          <path
            d={actualPath}
            fill="none"
            stroke="var(--muted)"
            strokeOpacity={anyActive ? 0.55 : 0.85}
            strokeWidth="1.8"
            strokeDasharray={anyActive ? "5 4" : undefined}
            vectorEffect="non-scaling-stroke"
          />

          {/* Simulated gold curve */}
          <motion.path
            d={simPath}
            fill="none"
            stroke="var(--gold)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
          />

          {/* Crosshair */}
          {hoverIdx != null && (
            <>
              <line
                x1={xAt(activeIdx)}
                x2={xAt(activeIdx)}
                y1={PAD_Y}
                y2={H_EQ - PAD_Y}
                stroke="var(--gold)"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={xAt(activeIdx)}
                cy={yEq(activePt.actual)}
                r="4"
                fill="var(--muted)"
                stroke="var(--surface)"
                strokeWidth="1.5"
              />
              <circle
                cx={xAt(activeIdx)}
                cy={yEq(activePt.sim)}
                r="5"
                fill="var(--gold)"
                stroke="var(--surface)"
                strokeWidth="2"
              />
            </>
          )}
        </svg>

        {/* Lower: Underwater Drawdown Strip */}
        <div className="mt-1 border-t border-line-soft pt-1">
          <div className="flex items-center justify-between px-1 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
            <span>Drawdown</span>
            <span className="num">Max {fmtDdVal(minDd)}</span>
          </div>
          <svg
            viewBox={`0 0 ${W} ${H_DD}`}
            preserveAspectRatio="none"
            className="h-[58px] w-full"
            role="img"
            aria-label="Actual versus simulated drawdown strip"
          >
            <line
              x1={PAD_X}
              x2={W - PAD_X}
              y1={DD_TOP}
              y2={DD_TOP}
              stroke="var(--line-soft)"
              strokeWidth="1"
            />
            <path d={simDdArea} fill="var(--gold)" fillOpacity="0.14" />
            <path
              d={actDdPath}
              fill="none"
              stroke="var(--muted)"
              strokeOpacity="0.45"
              strokeWidth="1.4"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={simDdPath}
              fill="none"
              stroke="var(--gold)"
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
            />
            {hoverIdx != null && (
              <line
                x1={xAt(activeIdx)}
                x2={xAt(activeIdx)}
                y1={DD_TOP}
                y2={DD_BOT}
                stroke="var(--gold)"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        </div>

        {/* Clean start/mid/end date axis */}
        <div className="num mt-0.5 flex items-center justify-between px-1 text-[10.5px] text-faint">
          <span>{series[0]!.date.slice(5)}</span>
          <span>{series[Math.floor(series.length / 2)]!.date.slice(5)}</span>
          <span>{series[series.length - 1]!.date.slice(5)}</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Control Tile: icon, click-to-type value, -/+, gold rail, switch    */
/* ------------------------------------------------------------------ */

const THUMB = 22;
const INSET = THUMB / 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function RuleControlTile({
  label,
  icon,
  iconTone,
  slot,
  min,
  max,
  step,
  prefix,
  suffix,
  onChange,
}: {
  label: string;
  icon: ReactNode;
  iconTone: InsightTone;
  slot: RuleSlot;
  min: number;
  max: number;
  step: number;
  prefix?: string;
  suffix?: string;
  onChange: (patch: Partial<RuleSlot>) => void;
}) {
  const reduce = useReducedMotion();
  const railRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastEmitRef = useRef<number>(slot.value);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const hi = Math.max(min + step, max);
  const pctOf = (v: number) => ((clamp(v, min, hi) - min) / (hi - min)) * 100;

  const pos = useMotionValue(pctOf(slot.value));
  const smooth = useSpring(pos, { stiffness: 760, damping: 48, mass: 0.5 });
  const x = reduce ? pos : smooth;
  const fillWidth = useTransform(x, (v) => `calc(${v}% + ${INSET}px)`);
  const thumbLeft = useTransform(x, (v) => `${v}%`);

  useEffect(() => {
    if (!draggingRef.current) pos.set(pctOf(slot.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot.value, min, hi]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const applyClientX = (clientX: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const raw = min + ratio * (hi - min);
    const snapped = clamp(Math.round(raw / step) * step, min, hi);
    pos.set(ratio * 100);
    if (snapped !== lastEmitRef.current || !slot.enabled) {
      lastEmitRef.current = snapped;
      haptic.selection();
      onChange({ enabled: true, value: snapped });
    }
  };

  const endDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    pos.set(pctOf(lastEmitRef.current));
  };

  const commitDraft = () => {
    const parsed = Number(draft.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) {
      const next = clamp(Math.round(parsed), min, hi * 2);
      haptic.selection();
      onChange({ enabled: true, value: next });
    }
    setEditing(false);
  };

  const handleEditKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitDraft();
    } else if (e.key === "Escape") {
      setEditing(false);
    }
  };

  const nudge = (delta: number) => {
    const next = clamp(slot.value + delta, min, hi);
    haptic.selection();
    onChange({ enabled: true, value: next });
  };

  const formattedValue = `${prefix ?? ""}${slot.value.toLocaleString("en-US")}${suffix ?? ""}`;

  return (
    <div
      className={cn(
        "disc-reveal flex h-full flex-col justify-between rounded-[20px] border p-4 shadow-[var(--shadow-rest)] backdrop-blur-xl",
        slot.enabled
          ? "border-gold/45 bg-[var(--card-bg)]"
          : "border-line bg-[var(--card-bg)]",
      )}
    >
      {/* Top: tinted icon + label + on/off switch */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <InsightIconCircle tone={iconTone} size="sm">
            {icon}
          </InsightIconCircle>
          <span className="disc-caps truncate text-[10.5px] font-semibold text-muted">
            {label}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={slot.enabled}
          aria-label={`Toggle ${label}`}
          onClick={() => {
            haptic.selection();
            onChange({ enabled: !slot.enabled });
          }}
          className={cn(
            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
            slot.enabled
              ? "border-gold bg-gold-strong"
              : "border-line bg-[var(--track-bg)]",
          )}
        >
          <span
            className={cn(
              "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150",
              slot.enabled ? "translate-x-[17px]" : "translate-x-[2px]",
            )}
          />
        </button>
      </div>

      {/* Middle: Click-to-type large value + -/+ buttons */}
      <div className="mt-3 flex items-center justify-between gap-2">
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            aria-label={`Edit ${label} value`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={handleEditKey}
            className="num w-[96px] rounded-[10px] border border-gold bg-[var(--inset-bg)] px-2 py-0.5 text-[20px] font-semibold text-ink"
          />
        ) : (
          <button
            type="button"
            title="Click to type a value"
            onClick={() => {
              setDraft(String(slot.value));
              setEditing(true);
            }}
            className={cn(
              "num rounded-[10px] px-1 py-0.5 text-left text-[22px] font-semibold tracking-tight transition-colors hover:bg-[var(--inset-bg)]",
              slot.enabled ? "text-ink" : "text-faint",
            )}
          >
            {formattedValue}
          </button>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Decrease ${label}`}
            onClick={() => nudge(-step)}
            className="grid h-7 w-7 place-items-center rounded-full border border-line bg-[var(--inset-bg)] text-[14px] font-semibold text-muted transition-colors hover:border-gold hover:text-ink"
          >
            &minus;
          </button>
          <button
            type="button"
            aria-label={`Increase ${label}`}
            onClick={() => nudge(step)}
            className="grid h-7 w-7 place-items-center rounded-full border border-line bg-[var(--inset-bg)] text-[14px] font-semibold text-muted transition-colors hover:border-gold hover:text-ink"
          >
            +
          </button>
        </div>
      </div>

      {/* Bottom: Gold rail with snapping ticks & glowing thumb */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={`${label} slider`}
        aria-valuemin={min}
        aria-valuemax={hi}
        aria-valuenow={slot.value}
        aria-valuetext={slot.enabled ? formattedValue : "Off"}
        style={{ touchAction: "none", paddingInline: INSET }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          lastEmitRef.current = slot.value;
          setDragging(true);
          applyClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) applyClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          endDrag();
        }}
        onPointerCancel={endDrag}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            nudge(-step);
          } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            nudge(step);
          }
        }}
        className="relative mt-3 flex h-8 cursor-grab select-none items-center rounded-full outline-none active:cursor-grabbing"
      >
        <div ref={railRef} className="relative h-full w-full">
          {/* Track */}
          <div
            aria-hidden="true"
            className="gold-slider-track pointer-events-none absolute top-1/2 h-[5px] -translate-y-1/2 rounded-full"
            style={{ left: -INSET, right: -INSET }}
          />
          {/* Snapping tick marks */}
          {[0, 25, 50, 75, 100].map((tickPct) => (
            <span
              key={tickPct}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/20"
              style={{ left: `${tickPct}%` }}
            />
          ))}
          {/* Gold fill */}
          <motion.div
            aria-hidden="true"
            className={cn(
              "gold-slider-fill pointer-events-none absolute top-1/2 h-[5px] -translate-y-1/2 rounded-full transition-opacity",
              slot.enabled ? "opacity-100" : "opacity-30",
            )}
            style={{ left: -INSET, width: fillWidth }}
          />
          {/* Thumb (glows while dragging) */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: thumbLeft, width: THUMB, height: THUMB }}
          >
            <motion.div
              className="gold-slider-thumb h-full w-full rounded-full"
              data-dragging={dragging}
              initial={false}
              animate={{ scale: dragging ? 1.15 : 1 }}
              transition={{ duration: 0.14, ease: EASE_OUT }}
            />
          </motion.div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Daily Impact Calendar Boxes (Green Better, Red Worse, Faint Same)  */
/* ------------------------------------------------------------------ */

function DailyImpactCalendarCard({
  days,
  currency,
  unit,
  openInfo,
  onToggleInfo,
  reduce,
}: {
  days: DailyComparisonPoint[];
  currency: CurrencyCode;
  unit: StatUnit;
  openInfo: boolean;
  onToggleInfo: () => void;
  reduce: boolean;
}) {
  const [focusedDate, setFocusedDate] = useState<string | null>(null);

  const summary = useMemo(() => {
    let better = 0;
    let worse = 0;
    let maxAbs = 0;
    for (const d of days) {
      const val = unit === "r" ? d.deltaR : d.deltaPnl;
      if (val > 0.005) better += 1;
      else if (val < -0.005) worse += 1;
      if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
    }
    return { better, worse, maxAbs: maxAbs || 1 };
  }, [days, unit]);

  const byMonth = useMemo(() => {
    const groups: { monthKey: string; label: string; items: DailyComparisonPoint[] }[] = [];
    const map = new Map<string, DailyComparisonPoint[]>();
    for (const d of days) {
      const mk = d.date.slice(0, 7);
      const arr = map.get(mk);
      if (arr) arr.push(d);
      else map.set(mk, [d]);
    }
    for (const [monthKey, items] of map.entries()) {
      const dt = new Date(`${monthKey}-15T12:00:00Z`);
      const label = dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
      groups.push({ monthKey, label, items });
    }
    return groups;
  }, [days]);

  const activeDay = useMemo(() => {
    if (days.length === 0) return null;
    if (focusedDate) {
      const hit = days.find((d) => d.date === focusedDate);
      if (hit) return hit;
    }
    // Default to the biggest changed day, or the latest day
    let best: DailyComparisonPoint | null = null;
    for (const d of days) {
      if (!best || Math.abs(d.deltaPnl) > Math.abs(best.deltaPnl)) best = d;
    }
    return best ?? days[days.length - 1]!;
  }, [days, focusedDate]);

  const fmtVal = (v: number) => (unit === "r" ? fmtR(v) : formatSignedMoney(v, currency));

  return (
    <InsightSectionCard>
      <InsightSectionHeader
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        iconTone="teal"
        title="Daily impact"
        right={
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-profit/80" />
              {summary.better} better
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-loss/80" />
              {summary.worse} worse
            </span>
            <InfoTrigger
              active={openInfo}
              label="Daily impact info"
              onClick={onToggleInfo}
            />
          </div>
        }
      />

      <InlineInfoNote open={openInfo} reduce={reduce}>
        Each square is one trading day. Green means the active rules improved that day&apos;s result,
        red means they reduced profit, and faint means unchanged. Hover or tap any box to inspect.
      </InlineInfoNote>

      {days.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-faint">—</div>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
            {byMonth.map((group) => (
              <div key={group.monthKey} className="space-y-1.5">
                <span className="block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-faint">
                  {group.label}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((d) => {
                    const val = unit === "r" ? d.deltaR : d.deltaPnl;
                    const intensity = Math.min(1, Math.abs(val) / summary.maxAbs);
                    const isBetter = val > 0.005;
                    const isWorse = val < -0.005;
                    const isFocused = activeDay?.date === d.date && focusedDate !== null;

                    return (
                      <button
                        key={d.date}
                        type="button"
                        aria-label={`${d.date}: ${fmtVal(val)}`}
                        onMouseEnter={() => setFocusedDate(d.date)}
                        onFocus={() => setFocusedDate(d.date)}
                        onClick={() => {
                          haptic.selection();
                          setFocusedDate(d.date);
                        }}
                        style={
                          isBetter
                            ? {
                                backgroundColor: `color-mix(in srgb, var(--profit) ${Math.round(28 + intensity * 62)}%, transparent)`,
                                borderColor: `color-mix(in srgb, var(--profit) ${Math.round(45 + intensity * 45)}%, transparent)`,
                              }
                            : isWorse
                              ? {
                                  backgroundColor: `color-mix(in srgb, var(--loss) ${Math.round(28 + intensity * 62)}%, transparent)`,
                                  borderColor: `color-mix(in srgb, var(--loss) ${Math.round(45 + intensity * 45)}%, transparent)`,
                                }
                              : undefined
                        }
                        className={cn(
                          "disc-cal-cell h-5 w-5 rounded-[5px] border",
                          !isBetter &&
                            !isWorse &&
                            "border-[var(--inset-border)] bg-[var(--inset-bg)]",
                          isFocused && "ring-1 ring-gold",
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Single fixed readout line below calendar */}
          {activeDay && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3 text-[12px] tabular-nums">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-ink">{formatDateMedium(activeDay.date)}</span>
                <span className="text-muted">
                  Actual{" "}
                  <strong className="num text-ink">
                    {fmtVal(unit === "r" ? activeDay.actualR : activeDay.actualPnl)}
                  </strong>
                </span>
                <span className="text-muted">
                  Rules{" "}
                  <strong className="num text-gold">
                    {fmtVal(unit === "r" ? activeDay.simulatedR : activeDay.simulatedPnl)}
                  </strong>
                </span>
                <span
                  className={cn(
                    "num font-semibold",
                    activeDay.deltaPnl > 0.005
                      ? "text-profit"
                      : activeDay.deltaPnl < -0.005
                        ? "text-loss"
                        : "text-faint",
                  )}
                >
                  {fmtVal(unit === "r" ? activeDay.deltaR : activeDay.deltaPnl)}
                </span>
              </div>
              <span className="text-[11.5px] text-faint">
                {activeDay.skippedTrades > 0
                  ? `${activeDay.skippedTrades} of ${activeDay.totalTrades} trades skipped`
                  : `${activeDay.totalTrades} ${activeDay.totalTrades === 1 ? "trade" : "trades"} · unchanged`}
              </span>
            </div>
          )}
        </>
      )}
    </InsightSectionCard>
  );
}

/* ------------------------------------------------------------------ */
/*  Redesigned Stop-for-the-Day Card                                   */
/* ------------------------------------------------------------------ */

function StopForTheDayCard({
  entries,
  matrix,
  currency,
  activeStop,
  activeCap,
  onSelectCombo,
  openInfo,
  onToggleInfo,
  reduce,
}: {
  entries: JournalEntry[];
  matrix: StopTargetMatrix;
  currency: CurrencyCode;
  activeStop: number | null;
  activeCap: number | null;
  onSelectCombo: (stopUsd: number | null, targetUsd: number | null) => void;
  openInfo: boolean;
  onToggleInfo: () => void;
  reduce: boolean;
}) {
  const sym = currencySymbol(currency);
  const [showGrid, setShowGrid] = useState(false);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  const analysis = useMemo(
    () => analyzeStopForDay(entries, activeStop, activeCap),
    [entries, activeStop, activeCap],
  );

  const maxMatrixDays = useMemo(() => {
    let m = 0;
    for (const row of matrix.rows) {
      for (const cell of row) {
        if (cell.daysChanged > m) m = cell.daysChanged;
      }
    }
    return m;
  }, [matrix]);

  const best = matrix.bestCell;
  const hasSelection = activeStop != null || activeCap != null;
  const isLowData = hasSelection
    ? analysis.daysChanged < 20
    : (best ? best.daysChanged : maxMatrixDays) < 20;

  const focusedDay = useMemo(() => {
    if (analysis.changedDays.length === 0) return null;
    if (hoveredDate) {
      const found = analysis.changedDays.find((d) => d.date === hoveredDate);
      if (found) return found;
    }
    return analysis.changedDays[0]!;
  }, [analysis.changedDays, hoveredDate]);

  const maxAbsDayDelta = useMemo(() => {
    let m = 0;
    for (const d of analysis.changedDays) {
      if (Math.abs(d.deltaPnl) > m) m = Math.abs(d.deltaPnl);
    }
    return m || 1;
  }, [analysis.changedDays]);

  // Balance bar proportions & gentle tip angle (-4deg toward saved, +4deg toward missed)
  const totalMoved = analysis.lossesAvoidedUsd + analysis.winnersMissedUsd;
  const savedPct = totalMoved > 0 ? (analysis.lossesAvoidedUsd / totalMoved) * 100 : 50;
  const missedPct = totalMoved > 0 ? 100 - savedPct : 50;
  const balanceTilt = totalMoved > 0 ? ((missedPct - savedPct) / 100) * 4.5 : 0;

  const fmtSaved = (v: number) =>
    Math.abs(v) < 0.005
      ? formatMoney(0, currency, { decimals: 0 })
      : `+${formatMoney(Math.abs(v), currency, { compact: Math.abs(v) >= 10000 })}`;
  const fmtMissed = (v: number) =>
    Math.abs(v) < 0.005
      ? formatMoney(0, currency, { decimals: 0 })
      : formatMoney(Math.abs(v), currency, { compact: Math.abs(v) >= 10000 });
  const fmtResult = (v: number) =>
    Math.abs(v) < 0.005
      ? formatMoney(0, currency, { decimals: 0 })
      : formatSignedMoney(v, currency, { compact: Math.abs(v) >= 10000 });

  const answerText = useMemo(() => {
    if (!best) return "Stopping early didn\u2019t help";
    const deltaLabel = formatSignedMoney(best.deltaUsd, currency, { compact: true });
    if (best.stopUsd != null && best.targetUsd == null) {
      return `Stop after losing ${sym}${best.stopUsd.toLocaleString("en-US")}: ${deltaLabel}`;
    }
    if (best.stopUsd == null && best.targetUsd != null) {
      return `Stop after making ${sym}${best.targetUsd.toLocaleString("en-US")}: ${deltaLabel}`;
    }
    return `Stop at \u2212${sym}${best.stopUsd} / +${sym}${best.targetUsd}: ${deltaLabel}`;
  }, [best, currency, sym]);

  return (
    <InsightSectionCard className="flex h-full flex-col">
      {/* 1. ANSWER FIRST */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <InsightIconCircle tone={best ? "gold" : "violet"} size="sm">
            {best ? (
              <Sparkles className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
          </InsightIconCircle>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-[16px] font-semibold tracking-tight text-ink sm:text-[17px]">
              {answerText}
            </h3>
            {isLowData && <InsightChip tone="neutral">Low data</InsightChip>}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-expanded={showGrid}
            onClick={() => {
              haptic.selection();
              setShowGrid((v) => !v);
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
              showGrid
                ? "border-gold bg-gold/[0.12] text-gold"
                : "border-line bg-[var(--inset-bg)] text-muted hover:border-gold hover:text-ink",
            )}
          >
            <GridIcon className="h-3 w-3" />
            Compare all
          </button>
          <InfoTrigger
            active={openInfo}
            label="Stop for the day info"
            onClick={onToggleInfo}
          />
        </div>
      </div>

      <InlineInfoNote open={openInfo} reduce={reduce}>
        Replays each day in time order without trimming the trade that crossed the limit. Losses
        avoided minus winners missed always equals the exact result.
      </InlineInfoNote>

      {entries.length === 0 ? (
        <div className="grid flex-1 place-items-center py-10 text-[13px] text-faint">—</div>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-4">
          {/* 2. TWO SIMPLE CHOICES */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="disc-caps text-[10px] font-semibold text-faint">
                Stop after losing
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stop after losing">
                {matrix.stopLevels.map((level, idx) => {
                  const selected = activeStop === level;
                  return (
                    <button
                      key={`loss-${idx}`}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelectCombo(level, activeCap)}
                      className={cn(
                        "disc-reveal num rounded-full border px-2.5 py-1 text-[11.5px] font-semibold",
                        selected
                          ? "border-gold bg-gold-strong text-on-gold"
                          : "border-[var(--inset-border)] bg-[var(--inset-bg)] text-muted hover:text-ink",
                      )}
                    >
                      {level == null ? "Off" : `\u2212${sym}${level.toLocaleString("en-US")}`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="disc-caps text-[10px] font-semibold text-faint">
                Stop after making
              </span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stop after making">
                {matrix.targetLevels.map((level, idx) => {
                  const selected = activeCap === level;
                  return (
                    <button
                      key={`cap-${idx}`}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelectCombo(activeStop, level)}
                      className={cn(
                        "disc-reveal num rounded-full border px-2.5 py-1 text-[11.5px] font-semibold",
                        selected
                          ? "border-gold bg-gold-strong text-on-gold"
                          : "border-[var(--inset-border)] bg-[var(--inset-bg)] text-muted hover:text-ink",
                      )}
                    >
                      {level == null ? "Off" : `+${sym}${level.toLocaleString("en-US")}`}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. SHOW WHAT IT COSTS AND SAVES */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
              <div className="disc-reveal flex flex-col justify-between rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5">
                <span className="disc-caps text-[10px] font-medium text-faint">Losses avoided</span>
                <p className="num mt-1 text-[19px] font-semibold tracking-tight text-profit">
                  <LiveNumber value={analysis.lossesAvoidedUsd} format={fmtSaved} />
                </p>
              </div>

              <span
                aria-hidden="true"
                className="hidden items-center justify-center text-[15px] font-semibold text-faint sm:flex"
              >
                &minus;
              </span>

              <div className="disc-reveal flex flex-col justify-between rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5">
                <span className="disc-caps text-[10px] font-medium text-faint">Winners missed</span>
                <p className="num mt-1 text-[19px] font-semibold tracking-tight text-loss">
                  <LiveNumber value={analysis.winnersMissedUsd} format={fmtMissed} />
                </p>
              </div>

              <span
                aria-hidden="true"
                className="hidden items-center justify-center text-[15px] font-semibold text-faint sm:flex"
              >
                =
              </span>

              <div className="disc-reveal flex flex-col justify-between rounded-[16px] border border-gold/35 bg-gold/[0.05] px-3.5 py-2.5">
                <span className="disc-caps text-[10px] font-medium text-gold">Result</span>
                <p
                  className={cn(
                    "num mt-1 text-[19px] font-semibold tracking-tight",
                    analysis.resultUsd > 0.005
                      ? "text-profit"
                      : analysis.resultUsd < -0.005
                        ? "text-loss"
                        : "text-muted",
                  )}
                >
                  <LiveNumber value={analysis.resultUsd} format={fmtResult} />
                </p>
              </div>
            </div>

            {/* Tipping balance bar + Changes X of Y days */}
            <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5">
              <div className="relative flex items-center justify-center py-1">
                <motion.div
                  animate={{ rotate: reduce ? 0 : balanceTilt }}
                  transition={{ duration: 0.22, ease: EASE_OUT }}
                  className="relative flex h-2 w-full overflow-hidden rounded-full bg-[var(--track-bg)]"
                >
                  <motion.div
                    animate={{ width: `${savedPct}%` }}
                    transition={{ duration: reduce ? 0 : 0.22, ease: EASE_OUT }}
                    className="h-full bg-profit/75"
                  />
                  <motion.div
                    animate={{ width: `${missedPct}%` }}
                    transition={{ duration: reduce ? 0 : 0.22, ease: EASE_OUT }}
                    className="h-full bg-loss/75"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gold shadow-xs"
                  />
                </motion.div>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums">
                <span className="text-profit">Saved {Math.round(savedPct)}%</span>
                <span className="font-medium text-muted">
                  Changes {analysis.daysChanged} of {analysis.totalDays} days
                </span>
                <span className="text-loss">Missed {Math.round(missedPct)}%</span>
              </div>
            </div>
          </div>

          {/* 4. SHOW THE DAYS (biggest effect first) */}
          <div className="space-y-2">
            {analysis.changedDays.length === 0 ? (
              <div className="flex h-[54px] items-center justify-between rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 text-[12px] text-faint">
                <span>No days changed</span>
                <span>Pick a stop or cap above</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {analysis.changedDays.map((day) => {
                    const isBetter = day.deltaPnl > 0.005;
                    const intensity = Math.min(1, Math.abs(day.deltaPnl) / maxAbsDayDelta);
                    const isFocused = focusedDay?.date === day.date;
                    return (
                      <button
                        key={day.date}
                        type="button"
                        aria-label={`${day.date}: ${formatSignedMoney(day.deltaPnl, currency)}`}
                        onMouseEnter={() => setHoveredDate(day.date)}
                        onFocus={() => setHoveredDate(day.date)}
                        onClick={() => {
                          haptic.selection();
                          setHoveredDate(day.date);
                        }}
                        style={
                          isBetter
                            ? {
                                backgroundColor: `color-mix(in srgb, var(--profit) ${Math.round(28 + intensity * 62)}%, transparent)`,
                                borderColor: `color-mix(in srgb, var(--profit) ${Math.round(45 + intensity * 45)}%, transparent)`,
                              }
                            : {
                                backgroundColor: `color-mix(in srgb, var(--loss) ${Math.round(28 + intensity * 62)}%, transparent)`,
                                borderColor: `color-mix(in srgb, var(--loss) ${Math.round(45 + intensity * 45)}%, transparent)`,
                              }
                        }
                        className={cn(
                          "disc-cal-cell h-6 w-6 rounded-[6px] border",
                          isFocused && "ring-1 ring-gold",
                        )}
                      />
                    );
                  })}
                </div>

                {/* Single fixed line: that day's trades — taken in gold, skipped faded */}
                {focusedDay && (
                  <div className="flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap rounded-[12px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2 text-[11.5px] tabular-nums">
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-semibold text-ink">
                        {formatDateMedium(focusedDay.date)}
                      </span>
                      <span
                        className={cn(
                          "num font-semibold",
                          focusedDay.deltaPnl > 0.005
                            ? "text-profit"
                            : focusedDay.deltaPnl < -0.005
                              ? "text-loss"
                              : "text-faint",
                        )}
                      >
                        {formatSignedMoney(focusedDay.deltaPnl, currency)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {focusedDay.trades.map((tr) => (
                        <span
                          key={tr.id}
                          className={cn(
                            "num rounded-full border px-2 py-0.5 text-[11px]",
                            tr.skipped
                              ? "border-line-soft bg-transparent text-faint opacity-50 line-through"
                              : "border-gold/45 bg-gold/[0.12] font-semibold text-gold",
                          )}
                        >
                          {formatSignedMoney(tr.pnl, currency, { compact: true })}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 5. FULL GRID (hidden behind Compare all) */}
          <AnimatePresence initial={false}>
            {showGrid && (
              <motion.div
                initial={reduce ? false : { height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={reduce ? undefined : { height: 0, opacity: 0 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="overflow-hidden border-t border-line-soft pt-3"
              >
                <div className="overflow-x-auto">
                  <div className="min-w-[480px] space-y-1.5">
                    <div className="grid grid-cols-[64px_repeat(5,minmax(0,1fr))] items-center gap-1.5 text-[10.5px] font-medium text-faint">
                      <span className="px-1">Stop / Cap</span>
                      {matrix.targetLevels.map((t, i) => (
                        <span key={i} className="num whitespace-nowrap text-center">
                          {t == null ? "Off" : `+${sym}${t}`}
                        </span>
                      ))}
                    </div>

                    {matrix.rows.map((row, rIdx) => {
                      const stopVal = matrix.stopLevels[rIdx];
                      return (
                        <div
                          key={rIdx}
                          className="grid grid-cols-[64px_repeat(5,minmax(0,1fr))] items-stretch gap-1.5"
                        >
                          <div className="num flex items-center whitespace-nowrap px-1 text-[11px] font-medium text-muted">
                            {stopVal == null ? "Off" : `\u2212${sym}${stopVal}`}
                          </div>

                          {row.map((cell, cIdx) => {
                            const isSelected =
                              activeStop === cell.stopUsd && activeCap === cell.targetUsd;
                            return (
                              <button
                                key={`${rIdx}-${cIdx}`}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => onSelectCombo(cell.stopUsd, cell.targetUsd)}
                                className={cn(
                                  "disc-reveal flex min-h-[46px] flex-col items-center justify-center rounded-[12px] border px-1 py-1.5 text-center",
                                  isSelected
                                    ? "border-gold bg-gold/[0.12]"
                                    : cell.isBest
                                      ? "border-gold/50 bg-gold/[0.06]"
                                      : "border-[var(--inset-border)] bg-[var(--inset-bg)]",
                                )}
                              >
                                <span
                                  className={cn(
                                    "num whitespace-nowrap text-[11.5px] font-semibold leading-tight",
                                    cell.deltaUsd > 0.005
                                      ? "text-profit"
                                      : cell.deltaUsd < -0.005
                                        ? "text-loss"
                                        : "text-muted",
                                  )}
                                >
                                  {cell.deltaUsd === 0
                                    ? formatMoney(0, currency, { decimals: 0 })
                                    : formatSignedMoney(cell.deltaUsd, currency, { compact: true })}
                                </span>
                                <span
                                  className={cn(
                                    "num mt-0.5 text-[9.5px] leading-none",
                                    isSelected || cell.isBest
                                      ? "font-semibold text-gold"
                                      : "text-faint",
                                  )}
                                >
                                  {isSelected
                                    ? "Active"
                                    : cell.isBest
                                      ? "Best"
                                      : `${cell.daysChanged}d`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </InsightSectionCard>
  );
}

/* ------------------------------------------------------------------ */
/*  LiveNumber — smooth number roll respecting reduced-motion          */
/* ------------------------------------------------------------------ */

function LiveNumber({ value, format }: { value: number; format: (v: number) => string }) {
  const reduce = useReducedMotion();
  const target = useMotionValue(value);
  const spring = useSpring(target, { stiffness: 360, damping: 38, mass: 0.55, restDelta: 0.001 });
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

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { resolveReplayStrategy } from "@/lib/strategies";
import { filterSessions, fmtDay, type BtFilter } from "@/components/lab/lab-model";
import { ReplaySessionPills } from "@/components/backtesting/replay-session-pills";
import { useUi } from "@/lib/ui-store";
import { scopeToPrimary } from "@/lib/challenges";
import {
  computeStats,
  filterAnalyticsEntries,
  type AnalyticsFilter,
  type StatUnit,
} from "@/lib/stats";
import { generateDemoEntries } from "@/lib/seed";
import { formatMoney, formatPct, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { PlusIcon, SparklesIcon } from "@/components/ui/icons";
import { PillButton, Ring } from "@/components/apple/apple-ui";
import { EquityCurve, type CurvePoint, type CurveTone } from "@/components/charts/equity-curve";
import { DailyBars } from "@/components/charts/daily-bars";
import { type ProgressTabId } from "@/components/progress/insight-banner";
import {
  FourWeekHeatmapCard,
  OverviewChartsRow,
  WorthKnowingRow,
} from "@/components/progress/overview-extras";
import { EdgeScoreCard } from "@/components/analytics/edge-score-card";
import { SliceBreakdown } from "@/components/progress/slice-breakdown";
import { BehaviourView } from "@/components/progress/behaviour-view";
import { DisciplineView } from "@/components/progress/discipline-view";
import { PropStatsView } from "@/components/progress/prop-stats-view";
import { StrategiesView } from "@/components/progress/strategies-view";
import { WhatIfView } from "@/components/progress/what-if-view";
import { MarketContextView } from "@/components/progress/market-context-view";
import { ExecutionMemoryView } from "@/components/progress/execution-memory-view";
import PracticePage from "@/app/(workspace)/practice/page";
import {
  DEFAULT_ANALYTICS_FILTER,
  isAnalyticsFiltered,
  parseFilterParams,
  writeFilterParams,
} from "@/components/progress/filter-bar";

const MIN_TRADES_THRESHOLD = 10;

const TABS: { id: ProgressTabId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "execution", label: "Execution" },
  { id: "context", label: "Context" },
  { id: "behaviour", label: "Behaviour" },
  { id: "what-if", label: "What if" },
  { id: "discipline", label: "Discipline" },
  { id: "prop", label: "Prop" },
  { id: "strategies", label: "Strategies" },
  { id: "practice", label: "Practise" },
];

const VALID_TABS = new Set<string>(TABS.map((t) => t.id));

function parseTabParam(): ProgressTabId {
  if (typeof window === "undefined") return "overview";
  const raw = new URLSearchParams(window.location.search).get("tab")?.toLowerCase() ?? "";
  return VALID_TABS.has(raw) ? (raw as ProgressTabId) : "overview";
}

function formatSignedR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

export default function ProgressPage() {
  const allEntries = useApp((s) => s.entries);
  const allPlans = useApp((s) => s.plans);
  const dailyPlans = useApp((s) => s.dailyPlans);
  const dayLogs = useApp((s) => s.dayLogs);
  const rawSettings = useApp((s) => s.settings);
  const updateDisciplineRules = useApp((s) => s.updateDisciplineRules);
  const toggleManualRuleCheck = useApp((s) => s.toggleManualRuleCheck);
  const feeLedger = rawSettings.feeLedger ?? [];
  const replaySessions = useBacktest((s) => s.sessions);
  const loadSessionList = useBacktest((s) => s.loadSessionList);
  useEffect(() => {
    void loadSessionList();
  }, [loadSessionList]);
  const openNewEntry = useUi((s) => s.openNewEntry);
  const reduce = useReducedMotion();

  const [tab, setTabState] = useState<ProgressTabId>("overview");
  const [filter, setFilterState] = useState<AnalyticsFilter>(DEFAULT_ANALYTICS_FILTER);
  const [unit] = useState<StatUnit>("currency");
  const [previewSample, setPreviewSample] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);

  // Lazily memoize sample data only when preview is enabled
  const sampleEntries = useMemo(
    () => (previewSample ? generateDemoEntries() : []),
    [previewSample],
  );

  // Sync ?tab= and filter query params on mount and browser back/forward
  useEffect(() => {
    const syncFromUrl = () => {
      setTabState(parseTabParam());
      setFilterState(parseFilterParams(window.location.search));
    };
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, []);

  const setTab = useCallback((next: ProgressTabId) => {
    haptic.selection();
    setTabState(next);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (next === "overview") params.delete("tab");
      else params.set("tab", next);
      const qs = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}`,
      );
    }
  }, []);

  const setFilter = useCallback((next: AnalyticsFilter) => {
    setFilterState(next);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      writeFilterParams(params, next);
      const qs = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}`,
      );
    }
  }, []);

  const resetFilter = useCallback(() => {
    setFilter(DEFAULT_ANALYTICS_FILTER);
  }, [setFilter]);

  const { entries: scopedEntries, settings, challenge } = useMemo(
    () => scopeToPrimary(rawSettings, allEntries),
    [rawSettings, allEntries],
  );

  const isLowData = scopedEntries.length < MIN_TRADES_THRESHOLD;
  const activeEntries = previewSample ? sampleEntries : scopedEntries;
  const playbook = useMemo(() => settings.playbook ?? [], [settings]);
  const challenges = useMemo(() => settings.challenges ?? [], [settings]);
  const filteredEntries = useMemo(() => {
    const base = filterAnalyticsEntries(activeEntries, filter, playbook);
    if (!filter.firm || filter.firm === "all") return base;
    if (filter.firm === "real") {
      return base.filter((e) => {
        if (!e.challengeId) return true;
        const ch = challenges.find((c) => c.id === e.challengeId);
        return !ch || (!ch.firmId && !ch.firmName);
      });
    }
    return base.filter((e) => {
      if (!e.challengeId) return false;
      const ch = challenges.find((c) => c.id === e.challengeId);
      return Boolean(ch && (ch.firmId === filter.firm || ch.firmName === filter.firm));
    });
  }, [activeEntries, filter, playbook, challenges]);
  const filteredReplaySessions = useMemo(() => {
    let list = filterSessions(
      replaySessions,
      "",
      "recent",
      (filter.replayStatus && filter.replayStatus !== "all" ? filter.replayStatus : "all") as BtFilter,
      filter.strategy && filter.strategy !== "all" ? filter.strategy : "all",
      filter.firm && filter.firm !== "all" ? filter.firm : "all",
      filter.replayWindow && filter.replayWindow !== "all" ? filter.replayWindow : "all",
    );
    if (filter.symbol && filter.symbol !== "all") {
      list = list.filter((s) => s.instruments.includes(filter.symbol!));
    }
    if (filter.window && filter.window !== "all" && list.length > 0) {
      const limitDays =
        filter.window === "7d" ? 7 : filter.window === "30d" ? 30 : filter.window === "42d" ? 42 : 90;
      const cutoff = new Date(Date.now() - limitDays * 86400_000).toISOString().slice(0, 10);
      list = list.filter((s) => s.dateRange.end.slice(0, 10) >= cutoff);
    }
    return list;
  }, [replaySessions, filter]);
  const filterKey = `${filter.window}:${filter.symbol ?? "all"}:${filter.side ?? "all"}:${filter.session ?? "all"}:${filter.strategy ?? "all"}:${filter.firm ?? "all"}:${filter.replayStatus ?? "all"}:${filter.replayWindow ?? "all"}`;

  const stats = useMemo(() => computeStats(filteredEntries, settings), [filteredEntries, settings]);

  // Build currency or cumulative-R curve points
  const { points, totalR, avgRPerDay, bestDayR, worstDayR } = useMemo(() => {
    if (unit === "currency") {
      const curve = stats.equityCurve;
      const pts: CurvePoint[] =
        curve.length > 0
          ? [
              { date: curve[0]!.date, equity: settings.startingEquity, pnl: 0, kind: "start" },
              ...curve.map((p) => ({ date: p.date, equity: p.equity, pnl: p.pnl, kind: "day" as const })),
            ]
          : [];
      return { points: pts, totalR: 0, avgRPerDay: 0, bestDayR: 0, worstDayR: 0 };
    }

    const byDayR = new Map<string, number>();
    for (const e of filteredEntries) {
      if (e.rr == null || !Number.isFinite(e.rr)) continue;
      byDayR.set(e.date, (byDayR.get(e.date) ?? 0) + e.rr);
    }
    const ordered = [...byDayR.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let running = 0;
    let best = -Infinity;
    let worst = Infinity;
    const pts: CurvePoint[] =
      ordered.length > 0 ? [{ date: ordered[0]![0], equity: 0, pnl: 0, kind: "start" }] : [];

    for (const [date, rDay] of ordered) {
      running += rDay;
      best = Math.max(best, rDay);
      worst = Math.min(worst, rDay);
      pts.push({ date, equity: running, pnl: rDay, kind: "day" });
    }

    return {
      points: pts,
      totalR: running,
      avgRPerDay: ordered.length > 0 ? running / ordered.length : 0,
      bestDayR: best === -Infinity ? 0 : best,
      worstDayR: worst === Infinity ? 0 : worst,
    };
  }, [unit, stats.equityCurve, settings.startingEquity, filteredEntries]);

  // Reset scrub when switching unit, filter, or dataset
  useEffect(() => {
    setScrub(null);
  }, [unit, previewSample, filterKey, filteredEntries.length]);

  const hasCurve = points.length >= 2;
  const picked = scrub != null ? points[scrub] : null;
  const baseVal = hasCurve ? points[0]!.equity : 0;
  const endVal = picked ? picked.equity : hasCurve ? points[points.length - 1]!.equity : 0;
  const deltaVal = endVal - baseVal;
  const curveTone: CurveTone = !hasCurve ? "neutral" : deltaVal > 0 ? "profit" : deltaVal < 0 ? "loss" : "neutral";

  const grossProfit = useMemo(
    () => filteredEntries.reduce((s, e) => (e.pnl > 0 ? s + e.pnl : s), 0),
    [filteredEntries],
  );
  const grossLoss = useMemo(
    () => filteredEntries.reduce((s, e) => (e.pnl < 0 ? s + Math.abs(e.pnl) : s), 0),
    [filteredEntries],
  );
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const pctVal = hasCurve && baseVal !== 0 && unit === "currency" ? deltaVal / Math.abs(baseVal) : null;
  const pctLabel =
    pctVal == null ? null : `${pctVal > 0 ? "+" : pctVal < 0 ? "\u2212" : ""}${Math.abs(pctVal * 100).toFixed(1)}%`;
  const netVal = unit === "r" ? totalR : stats.totalPnl;
  const toneOf = (v: number) => (v > 0 ? ("profit" as const) : v < 0 ? ("loss" as const) : undefined);

  const accountLabel = previewSample
    ? "Sample dataset · 4 months"
    : challenge
      ? challenge.name
      : "All accounts";

  return (
    <div className="apple space-y-6 pb-10">
      {/* Header */}
      <header className="ap-rise relative z-50 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="ap-eyebrow">{accountLabel}</p>
          <h1 className="ap-title mt-1.5">Analytics</h1>
        </div>
      </header>

      {/* Floating tab dock */}
      <nav aria-label="Analytics sections" className="ap-dock ap-glass no-scrollbar ap-rise ap-rise-2">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={cn(active ? "text-on-gold" : "text-muted hover:text-ink")}
            >
              {active && (
                <motion.span
                  layoutId="progress-tab-pill"
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }}
                  className="ap-thumb"
                />
              )}
              <span className="relative z-10">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sample Preview Banner */}
      {previewSample && (
        <div className="ap-glass flex flex-wrap items-center justify-between gap-3 rounded-full py-2 pl-5 pr-2">
          <div className="flex items-center gap-3 text-[13.5px]">
            <span className="rounded-full bg-gold/15 px-3 py-1 text-[12px] font-semibold text-gold">Sample preview</span>
            <span className="text-muted">
              {Math.max(0, MIN_TRADES_THRESHOLD - scopedEntries.length)} more real{" "}
              {MIN_TRADES_THRESHOLD - scopedEntries.length === 1 ? "trade" : "trades"} unlock live signals
            </span>
          </div>
          <PillButton size="sm" onClick={() => setPreviewSample(false)}>
            Exit preview
          </PillButton>
        </div>
      )}

      {/* Clean Empty State when < 10 real trades and not previewing (except Prop, Context, Execution, Practise, and Strategies with replay sessions) */}
      {isLowData && !previewSample && tab !== "prop" && tab !== "context" && tab !== "execution" && tab !== "discipline" && tab !== "practice" && !(tab === "strategies" && replaySessions.length > 0) ? (
        <section className="panel mx-auto max-w-xl px-6 py-14 text-center sm:px-12">
          <div className="relative mx-auto grid w-fit place-items-center">
            <Ring value={scopedEntries.length / MIN_TRADES_THRESHOLD} size={112} stroke={9} />
            <p className="kpi tabular absolute text-[26px] text-ink">
              {scopedEntries.length}
              <span className="text-faint">/{MIN_TRADES_THRESHOLD}</span>
            </p>
          </div>
          <h2 className="mt-7 text-[26px] font-semibold tracking-[-0.03em] text-ink">Your edge takes shape at {MIN_TRADES_THRESHOLD} trades</h2>
          <p className="mx-auto mt-2 max-w-sm text-[15px] text-muted">Keep logging, or explore with sample data.</p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <PillButton variant="gold" onClick={openNewEntry}>
              <PlusIcon className="h-4 w-4" />
              Log trade
            </PillButton>
            <PillButton onClick={() => setPreviewSample(true)}>
              <SparklesIcon className="h-4 w-4" />
              Try sample data
            </PillButton>
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          {tab !== "prop" && tab !== "practice" && filteredEntries.length === 0 && filteredReplaySessions.length === 0 && isAnalyticsFiltered(filter) ? (
            <section className="panel px-6 py-14 text-center">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">No matching trades</h2>
              <div className="mt-6">
                <PillButton onClick={resetFilter}>Reset filters</PillButton>
              </div>
            </section>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab}
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                className="space-y-5"
              >
                {tab === "overview" && (
                  <>
                    {/* Equity Curve (exact Home page Performance style) */}
                    <section className="panel overflow-hidden" aria-label="Equity curve">
                      <div className="px-5 pt-5 sm:px-8 sm:pt-7">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                            {unit === "r" ? "Cumulative R" : accountLabel}
                          </p>
                          <p className="num text-[12px] text-faint">
                            {stats.tradingDays} trading days · {stats.tradeCount} trades
                          </p>
                        </div>

                        <p className="kpi num mt-2.5 text-[40px] font-semibold leading-none text-ink sm:text-[54px]">
                          {unit === "r"
                            ? formatSignedR(endVal)
                            : formatMoney(endVal, settings.currency, { decimals: 2 })}
                        </p>

                        <p className="mt-2.5 min-h-[22px] text-[14px] leading-snug" aria-live="off">
                          {hasCurve ? (
                            <>
                              <span
                                className={cn(
                                  "num",
                                  curveTone === "profit"
                                    ? "text-profit"
                                    : curveTone === "loss"
                                      ? "text-loss"
                                      : "text-muted",
                                )}
                              >
                                {unit === "r"
                                  ? formatSignedR(deltaVal)
                                  : formatSignedMoney(deltaVal, settings.currency)}
                              </span>
                              {pctLabel && (
                                <span
                                  className={cn(
                                    "num ml-1.5 text-[13px]",
                                    curveTone === "profit"
                                      ? "text-profit/80"
                                      : curveTone === "loss"
                                        ? "text-loss/80"
                                        : "text-muted",
                                  )}
                                >
                                  {pctLabel}
                                </span>
                              )}
                              <span className="ml-2 text-muted">
                                {picked ? "on that day" : "in selected period"}
                              </span>
                            </>
                          ) : (
                            <span className="text-muted">
                              {unit === "r"
                                ? "Add R-multiples to your trades to plot cumulative R."
                                : "Log at least two trading days to plot your curve."}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="px-2 pb-3 pt-3 sm:px-5">
                        <EquityCurve
                          points={points}
                          currency={settings.currency}
                          unit={unit}
                          tone={curveTone}
                          baselineLabel={unit === "r" ? "0.0R baseline" : "Starting equity"}
                          emptyLabel={
                            unit === "r"
                              ? "Add R-multiples to your trades to plot cumulative R."
                              : "Log at least two trading days to plot your curve."
                          }
                          rangeKey={`${unit}:${previewSample ? "sample" : "live"}:${filterKey}:${points.length}`}
                          onScrub={setScrub}
                          spacious
                        />
                      </div>

                      {/* Hairline-divided key metrics strip (Home Performance style) */}
                      <dl
                        className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-3 xl:grid-cols-6"
                        aria-label="Key metrics"
                      >
                        <div className="bg-surface px-5 py-4">
                          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                            Net return
                          </dt>
                          <dd
                            className={cn(
                              "kpi num mt-1.5 text-[22px] leading-none",
                              toneOf(netVal) === "profit"
                                ? "text-profit"
                                : toneOf(netVal) === "loss"
                                  ? "text-loss"
                                  : "text-ink",
                            )}
                          >
                            {unit === "r"
                              ? formatSignedR(totalR)
                              : formatSignedMoney(stats.totalPnl, settings.currency, { compact: true })}
                          </dd>
                          <dd className="num mt-1.5 text-[11.5px] text-faint">
                            {stats.tradeCount} {stats.tradeCount === 1 ? "trade" : "trades"}
                          </dd>
                        </div>

                        <div className="flex items-start justify-between gap-2 bg-surface px-5 py-4">
                          <div>
                            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                              Win rate
                            </dt>
                            <dd
                              className={cn(
                                "kpi num mt-1.5 text-[22px] leading-none",
                                stats.winRate >= 0.5 ? "text-profit" : "text-loss",
                              )}
                            >
                              {formatPct(stats.winRate, 0)}
                            </dd>
                            <dd className="num mt-1.5 text-[11.5px] text-faint">
                              {stats.winningDays}W · {stats.losingDays}L
                            </dd>
                          </div>
                          <Ring
                            value={stats.winRate}
                            tone={stats.winRate >= 0.5 ? "profit" : "loss"}
                            size={34}
                            stroke={4.5}
                          />
                        </div>

                        <div className="bg-surface px-5 py-4">
                          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                            {unit === "r" ? "Avg R" : "Profit factor"}
                          </dt>
                          <dd
                            className={cn(
                              "kpi num mt-1.5 text-[22px] leading-none",
                              (unit === "r"
                                ? toneOf(stats.avgRR ?? 0)
                                : profitFactor >= 1
                                  ? "profit"
                                  : profitFactor > 0
                                    ? "loss"
                                    : undefined) === "profit"
                                ? "text-profit"
                                : (unit === "r"
                                      ? toneOf(stats.avgRR ?? 0)
                                      : profitFactor >= 1
                                        ? "profit"
                                        : profitFactor > 0
                                          ? "loss"
                                          : undefined) === "loss"
                                  ? "text-loss"
                                  : "text-ink",
                            )}
                          >
                            {unit === "r"
                              ? stats.avgRR != null
                                ? formatSignedR(stats.avgRR)
                                : "—"
                              : Number.isFinite(profitFactor)
                                ? profitFactor.toFixed(2)
                                : "∞"}
                          </dd>
                          <dd className="mt-1.5 text-[11.5px] text-faint">
                            {unit === "r" ? "Per trade" : "Gross win / loss"}
                          </dd>
                        </div>

                        <div className="bg-surface px-5 py-4">
                          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                            Average day
                          </dt>
                          <dd
                            className={cn(
                              "kpi num mt-1.5 text-[22px] leading-none",
                              toneOf(unit === "r" ? avgRPerDay : stats.avgDayPnl) === "profit"
                                ? "text-profit"
                                : toneOf(unit === "r" ? avgRPerDay : stats.avgDayPnl) === "loss"
                                  ? "text-loss"
                                  : "text-ink",
                            )}
                          >
                            {unit === "r"
                              ? formatSignedR(avgRPerDay)
                              : formatSignedMoney(stats.avgDayPnl, settings.currency, { compact: true })}
                          </dd>
                          <dd className="num mt-1.5 text-[11.5px] text-faint">
                            {stats.tradingDays} {stats.tradingDays === 1 ? "day" : "days"}
                          </dd>
                        </div>

                        <div className="bg-surface px-5 py-4">
                          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                            Best day
                          </dt>
                          <dd
                            className={cn(
                              "kpi num mt-1.5 text-[22px] leading-none",
                              toneOf(unit === "r" ? bestDayR : (stats.bestDay?.pnl ?? 0)) === "profit"
                                ? "text-profit"
                                : toneOf(unit === "r" ? bestDayR : (stats.bestDay?.pnl ?? 0)) === "loss"
                                  ? "text-loss"
                                  : "text-ink",
                            )}
                          >
                            {unit === "r"
                              ? formatSignedR(bestDayR)
                              : stats.bestDay
                                ? formatSignedMoney(stats.bestDay.pnl, settings.currency, { compact: true })
                                : "—"}
                          </dd>
                          <dd className="num mt-1.5 text-[11.5px] text-faint">
                            Worst{" "}
                            {unit === "r"
                              ? formatSignedR(worstDayR)
                              : stats.worstDay
                                ? formatSignedMoney(stats.worstDay.pnl, settings.currency, { compact: true })
                                : "—"}
                          </dd>
                        </div>

                        <div className="bg-surface px-5 py-4">
                          <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                            Max drawdown
                          </dt>
                          <dd
                            className={cn(
                              "kpi num mt-1.5 text-[22px] leading-none",
                              stats.drawdown > 0 ? "text-loss" : "text-ink",
                            )}
                          >
                            {stats.drawdown > 0
                              ? `\u2212${formatMoney(stats.drawdown, settings.currency, { compact: true })}`
                              : formatMoney(0, settings.currency)}
                          </dd>
                          <dd className="mt-1.5 text-[11.5px] text-faint">From peak</dd>
                        </div>
                      </dl>
                    </section>

                    <EdgeScoreCard
                      entries={filteredEntries}
                      startingBalance={settings.startingEquity}
                    />

                    <OverviewChartsRow
                      entries={filteredEntries}
                      unit={unit}
                      currency={settings.currency}
                    />

                    <WorthKnowingRow
                      entries={filteredEntries}
                      unit={unit}
                      currency={settings.currency}
                      challenge={challenge}
                      dayLogs={dayLogs}
                    />

                    <FourWeekHeatmapCard
                      entries={filteredEntries}
                      unit={unit}
                      currency={settings.currency}
                    />

                    <SliceBreakdown
                      entries={filteredEntries}
                      unit={unit}
                      currency={settings.currency}
                    />

                    {stats.daily.length > 0 && (
                      <section className="panel p-6" aria-label="Daily P&L">
                        <div className="mb-3 flex items-baseline justify-between">
                          <div>
                            <h2 className="text-[19px] font-semibold tracking-[-0.022em] text-ink">Daily P&amp;L</h2>
                          </div>
                          <span className="num text-[12px] text-faint">{stats.daily.length} sessions</span>
                        </div>
                        <DailyBars data={stats.daily} currency={settings.currency} height={220} />
                      </section>
                    )}

                    {filteredReplaySessions.length > 0 && (
                      <section className="panel overflow-hidden" aria-label="Backtest replays">
                        <div className="flex items-baseline justify-between border-b border-line-soft px-6 py-4">
                          <div>
                            <h2 className="text-[19px] font-semibold tracking-[-0.022em] text-ink">Backtest replays</h2>
                          </div>
                          <Link href="/backtesting" className="text-[12.5px] font-medium text-muted transition-colors hover:text-ink">
                            All replays ›
                          </Link>
                        </div>
                        <div className="divide-y divide-line-soft">
                          {filteredReplaySessions.map((sess) => {
                            const st = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
                            return (
                              <Link
                                key={sess.id}
                                href={`/backtesting/session?id=${sess.id}`}
                                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-[13.5px] transition-colors hover:bg-well"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate font-medium text-ink">{sess.sessionName}</span>
                                    <ReplaySessionPills session={sess} />
                                    {st && (
                                      <span className="inline-flex items-center gap-1.5 rounded-full bg-well px-2.5 py-0.5 text-[11.5px] font-medium text-ink">
                                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: st.color }} />
                                        <span>{st.name}</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="num mt-0.5 text-[12px] text-faint">
                                    {sess.instruments.join(" + ")} · {fmtDay(sess.dateRange.start)} · {sess.totalTrades}{" "}
                                    {sess.totalTrades === 1 ? "trade" : "trades"} · {Math.round(sess.winRate)}% win
                                    {sess.failureReason ? ` · ${sess.failureReason}` : ""}
                                  </p>
                                </div>
                                <span
                                  className={cn(
                                    "num shrink-0 font-semibold",
                                    sess.netPnl > 0 ? "text-profit" : sess.netPnl < 0 ? "text-loss" : "text-muted",
                                  )}
                                >
                                  {sess.netPnl === 0
                                    ? formatMoney(0, settings.currency)
                                    : formatSignedMoney(sess.netPnl, settings.currency, { compact: true })}
                                </span>
                              </Link>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </>
                )}

                {tab === "execution" && (
                  <ExecutionMemoryView
                    entries={filteredEntries}
                    currency={settings.currency}
                  />
                )}

                {tab === "context" && (
                  <MarketContextView
                    entries={filteredEntries}
                    plans={allPlans}
                    dailyPlans={dailyPlans}
                    unit={unit}
                    currency={settings.currency}
                  />
                )}

                {tab === "behaviour" && (
                  <BehaviourView entries={filteredEntries} unit={unit} currency={settings.currency} />
                )}

                {tab === "what-if" && (
                  <WhatIfView
                    entries={filteredEntries}
                    unit={unit}
                    currency={settings.currency}
                    startingEquity={settings.startingEquity}
                    targetEquity={settings.targetEquity}
                    maxDrawdown={settings.maxDrawdown}
                    challenge={challenge}
                  />
                )}

                {tab === "discipline" && (
                  <DisciplineView
                    entries={filteredEntries}
                    allEntries={previewSample ? sampleEntries : allEntries}
                    challenges={challenges}
                    startingEquity={settings.startingEquity}
                    plans={allPlans}
                    dailyPlans={dailyPlans}
                    dayLogs={dayLogs}
                    disciplineRules={rawSettings.disciplineRules}
                    onSaveDisciplineRules={updateDisciplineRules}
                    onToggleManualRule={toggleManualRuleCheck}
                    unit={unit}
                    currency={settings.currency}
                  />
                )}

                {tab === "prop" && (
                  <PropStatsView
                    challenges={rawSettings.challenges ?? []}
                    entries={allEntries}
                    feeLedger={feeLedger}
                    activeChallenge={challenge}
                    currency={settings.currency}
                  />
                )}

                {tab === "strategies" && (
                  <StrategiesView
                    entries={filteredEntries}
                    sessions={filteredReplaySessions}
                    unit={unit}
                    currency={settings.currency}
                  />
                )}

                {tab === "practice" && <PracticePage />}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      )}
    </div>
  );
}

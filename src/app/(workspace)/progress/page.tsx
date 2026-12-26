"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { filterSessions, type BtFilter } from "@/components/lab/lab-model";
import { useUi } from "@/lib/ui-store";
import { scopeToPrimary } from "@/lib/challenges";
import {
  filterAnalyticsEntries,
  type AnalyticsFilter,
  type StatUnit,
} from "@/lib/stats";
import { generateDemoBundleByScenario, type DemoScenario } from "@/lib/seed";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { PlusIcon, SparklesIcon } from "@/components/ui/icons";
import { PillButton, Ring } from "@/components/apple/apple-ui";
import { type ProgressTabId } from "@/components/progress/insight-banner";
import {
  ALL_PROGRESS_TAB_IDS,
  AnalyticsTabRail,
} from "@/components/progress/analytics-tab-rail";
import { OverviewView } from "@/components/progress/overview-view";
import { BehaviourView } from "@/components/progress/behaviour-view";
import { DisciplineView } from "@/components/progress/discipline-view";
import { PropStatsView } from "@/components/progress/prop-stats-view";
import { StrategiesView } from "@/components/progress/strategies-view";
import { WhatIfView } from "@/components/progress/what-if-view";
import { MarketContextView } from "@/components/progress/market-context-view";
import { ExecutionMemoryView } from "@/components/progress/execution-memory-view";
import { MathEdgeView } from "@/components/progress/math-edge-view";
import PracticePage from "@/app/(workspace)/practice/page";
import {
  DEFAULT_ANALYTICS_FILTER,
  isAnalyticsFiltered,
  parseFilterParams,
  writeFilterParams,
} from "@/components/progress/filter-bar";

const MIN_TRADES_THRESHOLD = 10;
const ALLOW_DEV_SAMPLE = process.env.NODE_ENV !== "production";

const VALID_TABS = new Set<string>(ALL_PROGRESS_TAB_IDS);

function parseTabParam(): ProgressTabId {
  if (typeof window === "undefined") return "overview";
  const raw = new URLSearchParams(window.location.search).get("tab")?.toLowerCase() ?? "";
  if (raw === "mindset") return "behaviour";
  if (raw === "math-statistics" || raw === "math-probability") return "math-edge";
  if (raw === "math-decisions") return "math-risk";
  return VALID_TABS.has(raw) ? (raw as ProgressTabId) : "overview";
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
  const [sampleScenario, setSampleScenario] = useState<DemoScenario | null>(null);
  const previewSample = ALLOW_DEV_SAMPLE && sampleScenario !== null;
  const setPreviewSample = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    if (!ALLOW_DEV_SAMPLE) return;
    setSampleScenario((prev) => {
      const boolVal = typeof next === "function" ? next(prev !== null) : next;
      return boolVal ? (prev ?? "1") : null;
    });
  }, []);

  // Lazily memoize the full mathematically populated sample bundle only when preview is enabled in dev
  const sampleBundle = useMemo(
    () => (ALLOW_DEV_SAMPLE && sampleScenario ? generateDemoBundleByScenario(sampleScenario) : null),
    [sampleScenario],
  );

  // Sync ?tab=, ?sample=1|2 (dev-only), and filter query params on mount and browser back/forward
  useEffect(() => {
    const syncFromUrl = () => {
      setTabState(parseTabParam());
      setFilterState(parseFilterParams(window.location.search));
      if (ALLOW_DEV_SAMPLE) {
        const s = new URLSearchParams(window.location.search).get("sample");
        if (s === "1" || s === "2") {
          setSampleScenario(s);
        }
      }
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
      window.scrollTo({ top: 0, behavior: "auto" });
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "auto" });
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

  const { entries: scopedEntries, settings: realSettings, challenge: realChallenge } = useMemo(
    () => scopeToPrimary(rawSettings, allEntries),
    [rawSettings, allEntries],
  );

  const isLowData = scopedEntries.length < MIN_TRADES_THRESHOLD;

  // Unified data bindings: seamlessly swap between live data and full sample bundle
  const effectiveSettings = useMemo(
    () =>
      sampleBundle
        ? {
            ...realSettings,
            startingEquity: sampleBundle.startingEquity,
            targetEquity: sampleBundle.targetEquity,
            maxDrawdown: sampleBundle.maxDrawdown,
            playbook: sampleBundle.playbook,
            challenges: sampleBundle.challenges,
            feeLedger: sampleBundle.feeLedger,
            disciplineRules: sampleBundle.disciplineRules,
          }
        : realSettings,
    [sampleBundle, realSettings],
  );

  const effectiveChallenge = sampleBundle ? sampleBundle.activeChallenge : realChallenge;
  const activeEntries = sampleBundle ? sampleBundle.entries : scopedEntries;
  const effectiveAllEntries = sampleBundle ? sampleBundle.entries : allEntries;
  const effectivePlans = sampleBundle ? sampleBundle.plans : allPlans;
  const effectiveDailyPlans = sampleBundle ? sampleBundle.dailyPlans : dailyPlans;
  const effectiveDayLogs = sampleBundle ? sampleBundle.dayLogs : dayLogs;
  const effectiveChallenges = useMemo(
    () => (sampleBundle ? sampleBundle.challenges : rawSettings.challenges ?? []),
    [sampleBundle, rawSettings.challenges],
  );
  const effectiveFeeLedger = sampleBundle ? sampleBundle.feeLedger : feeLedger;
  const effectiveDisciplineRules = sampleBundle
    ? sampleBundle.disciplineRules
    : rawSettings.disciplineRules;
  const effectiveReplaySessions = sampleBundle ? sampleBundle.replaySessions : replaySessions;
  const playbook = useMemo(() => effectiveSettings.playbook ?? [], [effectiveSettings]);

  const filteredEntries = useMemo(() => {
    const base = filterAnalyticsEntries(activeEntries, filter, playbook);
    if (!filter.firm || filter.firm === "all") return base;
    if (filter.firm === "real") {
      return base.filter((e) => {
        if (!e.challengeId) return true;
        const ch = effectiveChallenges.find((c) => c.id === e.challengeId);
        return !ch || (!ch.firmId && !ch.firmName);
      });
    }
    return base.filter((e) => {
      if (!e.challengeId) return false;
      const ch = effectiveChallenges.find((c) => c.id === e.challengeId);
      return Boolean(ch && (ch.firmId === filter.firm || ch.firmName === filter.firm));
    });
  }, [activeEntries, filter, playbook, effectiveChallenges]);

  const filteredReplaySessions = useMemo(() => {
    let list = filterSessions(
      effectiveReplaySessions,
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
  }, [effectiveReplaySessions, filter]);


  const accountLabel = sampleBundle
    ? `Sample dataset · ${sampleBundle.entries.length} trades · ${sampleBundle.challenges.length} accounts`
    : effectiveChallenge
      ? effectiveChallenge.name
      : "All accounts";

  return (
    <div className="apple space-y-6 pb-10">
      {/* Header */}
      <header className="ap-rise relative z-50 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ap-eyebrow">{accountLabel}</p>
          <h1 className="ap-title mt-1.5">Analytics</h1>
        </div>

        {ALLOW_DEV_SAMPLE && (
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              setPreviewSample((v) => !v);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12.5px] font-medium transition-all duration-200",
              previewSample
                ? "border-gold/45 bg-gold/[0.14] text-gold shadow-[0_6px_18px_rgba(229,169,60,0.16)] hover:bg-gold/[0.2]"
                : "border-line bg-[var(--card-bg)] text-muted shadow-[var(--shadow-rest)] backdrop-blur-xl hover:-translate-y-0.5 hover:border-gold/35 hover:text-ink",
            )}
          >
            <SparklesIcon className={cn("h-3.5 w-3.5", previewSample ? "text-gold" : "text-gold/80")} />
            <span>{previewSample ? "Exit sample data" : "Try sample data"}</span>
          </button>
        )}
      </header>

      {/* Floating 5-tab glass dock with hover popovers + inline sub-rail */}
      <AnalyticsTabRail activeTab={tab} onSelectTab={setTab} />

      {/* Sample Preview Banner (dev only) */}
      {ALLOW_DEV_SAMPLE && previewSample && sampleBundle && (
        <div className="ap-glass flex flex-wrap items-center justify-between gap-3 rounded-full py-2 pl-5 pr-2">
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <span className="rounded-full bg-gold/15 px-3 py-1 text-[11.5px] font-semibold text-gold">
              Sample preview
            </span>
            <span className="text-muted tabular-nums">
              {sampleBundle.entries.length} trades · {sampleBundle.plans.length} plans ·{" "}
              {sampleBundle.challenges.length} prop accounts · full execution &amp; Monte Carlo data
            </span>
          </div>
          <PillButton size="sm" onClick={() => setPreviewSample(false)}>
            Exit preview
          </PillButton>
        </div>
      )}

      {/* Clean Empty State when < 10 real trades and not previewing (except Prop, Context, Execution, Math Edge sub-tabs, Practise, and Strategies with replay sessions) */}
      {isLowData && !previewSample && tab !== "prop" && tab !== "prop-roi" && tab !== "prop-edge" && tab !== "context" && tab !== "execution" && tab !== "math-edge" && tab !== "math-statistics" && tab !== "math-probability" && tab !== "math-risk" && tab !== "math-decisions" && tab !== "discipline" && tab !== "practice" && !(tab === "strategies" && replaySessions.length > 0) ? (
        <section className="panel mx-auto max-w-xl px-6 py-14 text-center sm:px-12">
          <div className="relative mx-auto grid w-fit place-items-center">
            <Ring value={scopedEntries.length / MIN_TRADES_THRESHOLD} size={112} stroke={9} />
            <p className="kpi tabular absolute text-[26px] text-ink">
              {scopedEntries.length}
              <span className="text-faint">/{MIN_TRADES_THRESHOLD}</span>
            </p>
          </div>
          <h2 className="mt-7 text-[26px] font-semibold tracking-[-0.03em] text-ink">
            Your edge takes shape at {MIN_TRADES_THRESHOLD} trades
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-[15px] text-muted">
            {ALLOW_DEV_SAMPLE ? "Keep logging, or explore with sample data." : "Log a few more trades to unlock full performance analytics."}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <PillButton variant="gold" onClick={openNewEntry}>
              <PlusIcon className="h-4 w-4" />
              Log trade
            </PillButton>
            {ALLOW_DEV_SAMPLE && (
              <PillButton onClick={() => setPreviewSample(true)}>
                <SparklesIcon className="h-4 w-4" />
                Try sample data
              </PillButton>
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          {tab !== "prop" && tab !== "prop-roi" && tab !== "prop-edge" && tab !== "practice" && filteredEntries.length === 0 && filteredReplaySessions.length === 0 && isAnalyticsFiltered(filter) ? (
            <section className="panel px-6 py-14 text-center">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">
                No matching trades
              </h2>
              <div className="mt-6">
                <PillButton onClick={resetFilter}>Reset filters</PillButton>
              </div>
            </section>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${tab === "math-edge" || tab === "math-statistics" || tab === "math-probability" || tab === "math-risk" || tab === "math-decisions" ? "math-edge" : tab}:${previewSample ? "sample" : "live"}`}
                initial={reduce ? false : { opacity: 0, y: 8, scale: 0.994 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -5, scale: 0.996 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                {tab === "overview" && (
                  <OverviewView
                    entries={filteredEntries}
                    settings={effectiveSettings}
                    unit={unit}
                    challenge={effectiveChallenge}
                    dayLogs={effectiveDayLogs}
                    replaySessions={filteredReplaySessions}
                  />
                )}

                {(tab === "math-edge" ||
                  tab === "math-statistics" ||
                  tab === "math-probability" ||
                  tab === "math-risk" ||
                  tab === "math-decisions") && (
                  <MathEdgeView
                    section={tab === "math-risk" || tab === "math-decisions" ? "risk" : "score"}
                    entries={filteredEntries}
                    replaySessions={effectiveReplaySessions}
                    activeChallenge={effectiveChallenge}
                    isSamplePreview={previewSample}
                    onNavigateSection={(next) => setTab(next)}
                  />
                )}

                {tab === "execution" && (
                  <ExecutionMemoryView
                    entries={filteredEntries}
                    currency={effectiveSettings.currency}
                  />
                )}

                {tab === "context" && (
                  <MarketContextView
                    entries={filteredEntries}
                    plans={effectivePlans}
                    dailyPlans={effectiveDailyPlans}
                    unit={unit}
                    currency={effectiveSettings.currency}
                  />
                )}

                {tab === "behaviour" && (
                  <BehaviourView
                    entries={filteredEntries}
                    unit={unit}
                    currency={effectiveSettings.currency}
                  />
                )}

                {tab === "what-if" && (
                  <WhatIfView
                    entries={filteredEntries}
                    unit={unit}
                    currency={effectiveSettings.currency}
                    startingEquity={effectiveSettings.startingEquity}
                    targetEquity={effectiveSettings.targetEquity}
                    maxDrawdown={effectiveSettings.maxDrawdown}
                    challenge={effectiveChallenge}
                    disciplineRules={effectiveDisciplineRules}
                    ruleSet={effectiveSettings.rules}
                  />
                )}

                {tab === "discipline" && (
                  <DisciplineView
                    entries={filteredEntries}
                    allEntries={effectiveAllEntries}
                    challenges={effectiveChallenges}
                    startingEquity={effectiveSettings.startingEquity}
                    plans={effectivePlans}
                    dailyPlans={effectiveDailyPlans}
                    dayLogs={effectiveDayLogs}
                    disciplineRules={effectiveDisciplineRules}
                    onSaveDisciplineRules={previewSample ? () => {} : updateDisciplineRules}
                    onToggleManualRule={previewSample ? () => {} : toggleManualRuleCheck}
                    unit={unit}
                    currency={effectiveSettings.currency}
                  />
                )}

                {(tab === "prop" || tab === "prop-roi" || tab === "prop-edge") && (
                  <PropStatsView
                    mode={tab === "prop-roi" ? "roi" : tab === "prop-edge" ? "edge" : "insights"}
                    challenges={effectiveChallenges}
                    entries={effectiveAllEntries}
                    feeLedger={effectiveFeeLedger}
                    activeChallenge={effectiveChallenge}
                    currency={effectiveSettings.currency}
                    entriesOverride={sampleBundle ? sampleBundle.entries : undefined}
                  />
                )}

                {tab === "strategies" && (
                  <StrategiesView
                    entries={filteredEntries}
                    sessions={filteredReplaySessions}
                    unit={unit}
                    currency={effectiveSettings.currency}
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

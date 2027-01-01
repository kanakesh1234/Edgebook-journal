"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { motion, useReducedMotion } from "motion/react";
import { useBacktest } from "@/lib/backtesting/store";
import {
  clearBacktestSyncError,
  listBacktestSessions,
  retryBacktestCloudSync,
  subscribeBacktestSyncError,
  type BacktestSyncError,
  type PersistedSession,
} from "@/lib/backtesting/persistence";
import { useApp } from "@/lib/store";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { PlusIcon } from "@/components/ui/icons";
import { LabProvider, useLab } from "@/components/lab/lab-overlays";
import { BacktestsView } from "@/components/lab/backtesting";
import { PayoutsRoiView } from "@/components/backtesting/backtesting-economics";
import { BacktestingInsightsView } from "@/components/backtesting/backtesting-insights";
import { FirmEdgeView } from "@/components/backtesting/firm-edge-view";
import { FilterSortMenu, SearchField, btnPrimary, type MenuGroup } from "@/components/lab/lab-ui";
import {
  BT_FILTERS,
  BT_SORTS,
  buildFirmFilterOptions,
  buildWindowFilterOptions,
  type BtFilter,
  type BtSort,
  type ChallengeInfo,
  type SetupInfo,
} from "@/components/lab/lab-model";
import "@/components/lab/lab.css";

const EMPTY_SETUPS: SetupInfo[] = [];
const EMPTY_CHALLENGES: ChallengeInfo[] = [];

type BacktestingTab = "sessions" | "insights" | "payouts" | "edge";

const BACKTESTING_TABS: { id: BacktestingTab; label: string }[] = [
  { id: "sessions", label: "Sessions" },
  { id: "insights", label: "Insights" },
  { id: "payouts", label: "ROI" },
  { id: "edge", label: "Firm Edge" },
];

const VALID_BT_TABS = new Set<string>(BACKTESTING_TABS.map((t) => t.id));

function parseBtTabParam(): BacktestingTab {
  if (typeof window === "undefined") return "sessions";
  const raw = new URLSearchParams(window.location.search).get("tab")?.toLowerCase() ?? "";
  return VALID_BT_TABS.has(raw) ? (raw as BacktestingTab) : "sessions";
}

/**
 * Dedicated Backtesting workspace — independent main sidebar destination.
 * Preserves the replay engine, session creation, and saved session library.
 */
export default function BacktestingPage() {
  return (
    <LabProvider setups={EMPTY_SETUPS} challenges={EMPTY_CHALLENGES}>
      <BacktestingWorkspace />
    </LabProvider>
  );
}

function BacktestingWorkspace() {
  const router = useRouter();
  const lab = useLab();
  const reduce = useReducedMotion();
  const setups = useApp((s) => s.settings.playbook ?? []);
  const sessions = useBacktest((s) => s.sessions);
  const sessionsLoading = useBacktest((s) => s.sessionsLoading);
  const loadSessionList = useBacktest((s) => s.loadSessionList);

  const [tab, setTabState] = useState<BacktestingTab>("sessions");
  const [fullSessions, setFullSessions] = useState<PersistedSession[]>([]);
  const [syncError, setSyncError] = useState<BacktestSyncError | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);
  const lastFocusRefreshRef = useRef(0);

  useEffect(() => {
    setTabState(parseBtTabParam());
  }, []);

  // Pre-warm backtesting sub-routes so clicking a session, charts, or payout navigates immediately.
  useEffect(() => {
    router.prefetch("/backtesting/detail");
    router.prefetch("/backtesting/session");
    router.prefetch("/backtesting/payout");
    router.prefetch("/backtesting/create");
  }, [router]);

  useEffect(() => subscribeBacktestSyncError(setSyncError), []);

  const needsFullSessions = tab === "insights" || tab === "payouts";

  const reloadFullSessions = useCallback(async () => {
    await loadSessionList();
    if (needsFullSessions) {
      try {
        const raw = await listBacktestSessions();
        setFullSessions(raw);
      } catch {
        // ignore IndexedDB read error
      }
    }
  }, [loadSessionList, needsFullSessions]);

  const setTab = useCallback(
    (next: BacktestingTab) => {
      haptic.selection();
      setTabState(next);
      if (next === "insights" || next === "payouts") {
        void listBacktestSessions().then(setFullSessions).catch(() => undefined);
      }
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (next === "sessions") url.searchParams.delete("tab");
        else url.searchParams.set("tab", next);
        window.history.replaceState({}, "", url.toString());
      }
    },
    [],
  );

  useEffect(() => {
    void loadSessionList();
  }, [loadSessionList]);

  useEffect(() => {
    const onExplicitRefresh = () => {
      void reloadFullSessions();
    };
    const onThrottledRefresh = () => {
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 5_000) return;
      lastFocusRefreshRef.current = now;
      void reloadFullSessions();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") onThrottledRefresh();
    };
    window.addEventListener("focus", onThrottledRefresh);
    window.addEventListener("storage", onExplicitRefresh);
    window.addEventListener("edgebook:backtest-updated", onExplicitRefresh);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onThrottledRefresh);
      window.removeEventListener("storage", onExplicitRefresh);
      window.removeEventListener("edgebook:backtest-updated", onExplicitRefresh);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [reloadFullSessions]);

  useEffect(() => {
    if (!needsFullSessions) return;
    let alive = true;
    void listBacktestSessions()
      .then((raw) => {
        if (alive) setFullSessions(raw);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [sessions, needsFullSessions]);

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 150);
  const [sort, setSort] = useState<BtSort>("recent");
  const [status, setStatus] = useState<BtFilter>("all");
  const [strategy, setStrategy] = useState<string>("all");
  const [firm, setFirm] = useState<string>("all");
  const [windowFilter, setWindowFilter] = useState<string>("all");
  const [selectMode, setSelectMode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!inputRef.current) return;
      e.preventDefault();
      inputRef.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const clear = useCallback(() => {
    setQuery("");
    setStatus("all");
    setSort("recent");
    setStrategy("all");
    setFirm("all");
    setWindowFilter("all");
  }, []);

  const firmOptions = useMemo(() => buildFirmFilterOptions(sessions), [sessions]);
  const windowOptions = useMemo(() => buildWindowFilterOptions(sessions), [sessions]);

  const strategyOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of setups) map.set(s.id, s.name);
    for (const sess of sessions) {
      if (sess.strategyId && sess.strategyName && !map.has(sess.strategyId)) {
        map.set(sess.strategyId, sess.strategyName);
      }
    }
    const items = Array.from(map.entries()).map(([id, label]) => ({ id, label }));
    return [
      { id: "all", label: "All strategies" },
      ...items,
      { id: "none", label: "No strategy" },
    ];
  }, [setups, sessions]);

  const groups: MenuGroup[] = useMemo(
    () => [
      { label: "Result / Status", value: status, options: BT_FILTERS, onChange: (id) => setStatus(id as BtFilter) },
      ...(firmOptions.length > 2
        ? [{ label: "Prop firm", value: firm, options: firmOptions, onChange: (id: string) => setFirm(id) }]
        : []),
      ...(windowOptions.length > 2
        ? [{ label: "Time window", value: windowFilter, options: windowOptions, onChange: (id: string) => setWindowFilter(id) }]
        : []),
      ...(strategyOptions.length > 2
        ? [{ label: "Strategy", value: strategy, options: strategyOptions, onChange: (id: string) => setStrategy(id) }]
        : []),
      { label: "Sort by", value: sort, options: BT_SORTS, onChange: (id) => setSort(id as BtSort) },
    ],
    [status, firm, firmOptions, windowFilter, windowOptions, strategy, strategyOptions, sort],
  );
  const dirty = status !== "all" || sort !== "recent" || strategy !== "all" || firm !== "all" || windowFilter !== "all";

  return (
    <div className="w-full space-y-5 pb-28 sm:pb-16">
      {/* Floating Top Rail — Sessions | Insights | ROI | Firm Edge */}
      <div className="apple pt-1">
        <nav aria-label="Backtesting sections" className="ap-dock ap-glass no-scrollbar">
          {BACKTESTING_TABS.map((t) => {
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
                    layoutId="backtesting-top-rail-pill"
                    transition={
                      reduce ? { duration: 0 } : { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }
                    }
                    className="ap-thumb"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {syncError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-loss/35 bg-loss/[0.08] px-4 py-2.5 text-[13px] text-ink"
        >
          <span>{syncError.message}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={retryingSync}
              onClick={async () => {
                setRetryingSync(true);
                try { await retryBacktestCloudSync(); } finally { setRetryingSync(false); }
              }}
              className="rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-[12px] font-medium text-gold hover:bg-gold/25"
            >
              {retryingSync ? "Syncing…" : "Retry sync"}
            </button>
            <button
              type="button"
              onClick={() => clearBacktestSyncError()}
              className="rounded-full border border-line px-2.5 py-1 text-[12px] text-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            {tab === "sessions"
              ? "Backtesting"
              : tab === "insights"
                ? "Insights"
                : tab === "payouts"
                  ? "ROI"
                  : "Firm Edge"}
          </h1>
          {tab === "sessions" && (
            <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted">
              Market replay and session testing — pick up where you left off or start a new run.
            </p>
          )}
        </div>

        {tab !== "edge" && (
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              lab.newSession();
            }}
            className={cn(btnPrimary, "shrink-0 rounded-full px-5")}
          >
            <PlusIcon className="h-4 w-4" />
            <span>New session</span>
          </button>
        )}
      </header>

      {tab === "sessions" ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-full sm:w-64">
              <SearchField
                inputRef={inputRef}
                value={query}
                onChange={setQuery}
                placeholder="Search backtest sessions"
                pill
              />
            </div>
            <FilterSortMenu label="Filter" dirty={dirty} groups={groups} onReset={clear} pill />
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setSelectMode((m) => !m);
                }}
                className="ml-auto h-10 rounded-full border border-gold/40 bg-gold/[0.08] px-4 text-[14px] font-medium text-gold outline-none transition-colors hover:bg-gold/15 active:bg-gold/20 focus-visible:ring-2 focus-visible:ring-gold-strong/50"
              >
                {selectMode ? "Done" : "Select"}
              </button>
            )}
          </div>

          <div>
            <BacktestsView
              sessions={sessions}
              loading={sessionsLoading}
              query={debouncedQuery}
              sort={sort}
              status={status}
              strategy={strategy}
              firm={firm}
              windowFilter={windowFilter}
              onClear={clear}
              selectMode={selectMode}
              onSelectModeChange={setSelectMode}
            />
          </div>
        </>
      ) : tab === "insights" ? (
        <BacktestingInsightsView
          sessions={fullSessions}
          onNewSession={() => lab.newSession()}
        />
      ) : tab === "payouts" ? (
        <PayoutsRoiView
          sessions={fullSessions}
          onReload={reloadFullSessions}
          onNewSession={() => lab.newSession()}
        />
      ) : (
        <FirmEdgeView />
      )}
    </div>
  );
}

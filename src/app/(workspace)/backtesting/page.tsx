"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import { useApp } from "@/lib/store";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { PlusIcon } from "@/components/ui/icons";
import { LabProvider, useLab } from "@/components/lab/lab-overlays";
import { BacktestsView } from "@/components/lab/backtesting";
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
  const lab = useLab();
  const setups = useApp((s) => s.settings.playbook ?? []);
  const sessions = useBacktest((s) => s.sessions);
  const sessionsLoading = useBacktest((s) => s.sessionsLoading);
  const loadSessionList = useBacktest((s) => s.loadSessionList);

  useEffect(() => {
    void loadSessionList();
  }, [loadSessionList]);

  const [query, setQuery] = useState("");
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
    <div className="w-full pb-28 sm:pb-16">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Backtesting
          </h1>
          <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-muted">
            Market replay and session testing — pick up where you left off or start a new run.
          </p>
        </div>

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
      </header>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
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

      <div className="mt-6">
        <BacktestsView
          sessions={sessions}
          loading={sessionsLoading}
          query={query}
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
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { JournalEntry } from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { useApp } from "@/lib/store";
import { resolveReplayStrategy, strategyColor } from "@/lib/strategies";
import { BT_FILTERS, buildFirmFilterOptions, buildWindowFilterOptions, type BtFilter } from "@/components/lab/lab-model";
import type { AnalyticsFilter, AnalyticsWindow } from "@/lib/stats-deep";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { CheckIcon, ChevronDownIcon, XIcon } from "@/components/ui/icons";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

export const DEFAULT_ANALYTICS_FILTER: AnalyticsFilter = {
  window: "all",
  symbol: "all",
  side: "all",
  session: "all",
  strategy: "all",
  firm: "all",
  replayStatus: "all",
  replayWindow: "all",
};

export const WINDOW_OPTIONS: { id: AnalyticsWindow; label: string }[] = [
  { id: "7d", label: "1W" },
  { id: "30d", label: "1M" },
  { id: "all", label: "All" },
];

const VALID_WINDOWS = new Set<string>(WINDOW_OPTIONS.map((w) => w.id));

const SIDE_OPTIONS: { id: "all" | "long" | "short"; label: string }[] = [
  { id: "all", label: "All sides" },
  { id: "long", label: "Long" },
  { id: "short", label: "Short" },
];

export const STANDARD_SESSIONS = ["Pre-market", "NY AM", "Lunch", "NY PM", "After hours"] as const;
const VALID_SESSIONS = new Set<string>([...STANDARD_SESSIONS, "Untimed"]);

export function isAnalyticsFiltered(filter: AnalyticsFilter): boolean {
  return (
    filter.window !== "all" ||
    (filter.symbol != null && filter.symbol !== "all") ||
    (filter.side != null && filter.side !== "all") ||
    (filter.session != null && filter.session !== "all") ||
    (filter.strategy != null && filter.strategy !== "all") ||
    (filter.firm != null && filter.firm !== "all") ||
    (filter.replayStatus != null && filter.replayStatus !== "all") ||
    (filter.replayWindow != null && filter.replayWindow !== "all")
  );
}

export function parseFilterParams(search: string): AnalyticsFilter {
  const params = new URLSearchParams(search);
  const rawWindow = params.get("window")?.toLowerCase() ?? "";
  const windowVal: AnalyticsWindow = VALID_WINDOWS.has(rawWindow)
    ? (rawWindow as AnalyticsWindow)
    : "all";

  const rawSymbol = params.get("symbol")?.trim() ?? "";
  const symbol = rawSymbol.length > 0 && rawSymbol !== "all" ? rawSymbol : "all";

  const rawSide = params.get("side")?.toLowerCase() ?? "";
  const side: "all" | "long" | "short" =
    rawSide === "long" || rawSide === "short" ? rawSide : "all";

  const rawSession = params.get("session")?.trim() ?? "";
  const session = VALID_SESSIONS.has(rawSession) ? rawSession : "all";

  const rawStrategy = params.get("strategy")?.trim() ?? "";
  const strategy = rawStrategy.length > 0 && rawStrategy !== "all" ? rawStrategy : "all";

  const rawFirm = params.get("firm")?.trim() ?? "";
  const firm = rawFirm.length > 0 && rawFirm !== "all" ? rawFirm : "all";

  const rawReplayStatus = params.get("result")?.trim() ?? "";
  const replayStatus = rawReplayStatus.length > 0 && rawReplayStatus !== "all" ? rawReplayStatus : "all";

  const rawReplayWindow = params.get("rwin")?.trim() ?? "";
  const replayWindow = rawReplayWindow.length > 0 && rawReplayWindow !== "all" ? rawReplayWindow : "all";

  return { window: windowVal, symbol, side, session, strategy, firm, replayStatus, replayWindow };
}

export function writeFilterParams(params: URLSearchParams, filter: AnalyticsFilter): void {
  if (filter.window && filter.window !== "all") params.set("window", filter.window);
  else params.delete("window");

  if (filter.symbol && filter.symbol !== "all") params.set("symbol", filter.symbol);
  else params.delete("symbol");

  if (filter.side && filter.side !== "all") params.set("side", filter.side);
  else params.delete("side");

  if (filter.session && filter.session !== "all") params.set("session", filter.session);
  else params.delete("session");

  if (filter.strategy && filter.strategy !== "all") params.set("strategy", filter.strategy);
  else params.delete("strategy");

  if (filter.firm && filter.firm !== "all") params.set("firm", filter.firm);
  else params.delete("firm");

  if (filter.replayStatus && filter.replayStatus !== "all") params.set("result", filter.replayStatus);
  else params.delete("result");

  if (filter.replayWindow && filter.replayWindow !== "all") params.set("rwin", filter.replayWindow);
  else params.delete("rwin");
}

type MenuId = "symbol" | "side" | "session" | "strategy" | "firm" | "result" | "rwin";

interface DropdownOption {
  id: string;
  label: string;
  color?: string;
}

export interface ProgressFilterBarProps {
  entries: JournalEntry[];
  replaySessions?: BacktestSessionSummary[];
  filteredCount: number;
  filter: AnalyticsFilter;
  onChange: (next: AnalyticsFilter) => void;
  onReset: () => void;
}

export function ProgressFilterBar({
  entries,
  replaySessions = [],
  filteredCount,
  filter,
  onChange,
  onReset,
}: ProgressFilterBarProps) {
  const playbook = useApp((s) => s.settings.playbook ?? []);
  const challenges = useApp((s) => s.settings.challenges ?? []);
  const reduce = useReducedMotion();
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const symbolOptions = useMemo<DropdownOption[]>(() => {
    const set = new Set<string>();
    for (const e of entries) {
      const sym = e.instrument?.trim();
      if (sym) set.add(sym);
    }
    if (filter.symbol && filter.symbol !== "all") set.add(filter.symbol);
    const sorted = [...set].sort((a, b) => a.localeCompare(b));
    return [{ id: "all", label: "All instruments" }, ...sorted.map((s) => ({ id: s, label: s }))];
  }, [entries, filter.symbol]);

  const sessionOptions = useMemo<DropdownOption[]>(() => {
    const hasUntimed = entries.some((e) => !e.entryTime || !e.entryTime.trim());
    const sessions: string[] = [...STANDARD_SESSIONS];
    if (hasUntimed || filter.session === "Untimed") sessions.push("Untimed");
    return [{ id: "all", label: "All sessions" }, ...sessions.map((s) => ({ id: s, label: s }))];
  }, [entries, filter.session]);

  const strategyOptions = useMemo<DropdownOption[]>(() => {
    const map = new Map<string, DropdownOption>();
    for (const s of playbook) {
      map.set(s.id, { id: s.id, label: s.name, color: strategyColor(s) });
    }
    for (const sess of replaySessions) {
      const resolved = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
      if (resolved && !map.has(resolved.id)) {
        map.set(resolved.id, { id: resolved.id, label: resolved.name, color: resolved.color });
      }
    }
    for (const e of entries) {
      const name = e.setup?.trim();
      if (!name) continue;
      const byId = e.setupId ? playbook.find((s) => s.id === e.setupId) : undefined;
      if (byId) continue;
      if (![...map.values()].some((opt) => opt.label.toLowerCase() === name.toLowerCase())) {
        map.set(name, { id: name, label: name, color: strategyColor({ id: name, name }) });
      }
    }
    const items = [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
    return [
      { id: "all", label: "All strategies" },
      ...items,
      { id: "none", label: "No strategy" },
    ];
  }, [playbook, replaySessions, entries]);

  const firmOptions = useMemo<DropdownOption[]>(
    () => buildFirmFilterOptions([...replaySessions, ...challenges]),
    [replaySessions, challenges],
  );
  const windowOptions = useMemo<DropdownOption[]>(
    () => buildWindowFilterOptions(replaySessions),
    [replaySessions],
  );
  const resultOptions = useMemo<DropdownOption[]>(
    () => BT_FILTERS.filter((f) => f.id === "all" || f.id === "passed" || f.id === "failed" || f.id === "open" || f.id === "completed"),
    [],
  );

  const filtered = isAnalyticsFiltered(filter);

  const activeSymbol = filter.symbol && filter.symbol !== "all" ? filter.symbol : "all";
  const activeSide = filter.side && filter.side !== "all" ? filter.side : "all";
  const activeSession = filter.session && filter.session !== "all" ? filter.session : "all";
  const activeStrategy = filter.strategy && filter.strategy !== "all" ? filter.strategy : "all";
  const activeStrategyOpt = strategyOptions.find((o) => o.id === activeStrategy);
  const activeFirm = filter.firm && filter.firm !== "all" ? filter.firm : "all";
  const activeFirmOpt = firmOptions.find((o) => o.id === activeFirm);
  const activeResult = filter.replayStatus && filter.replayStatus !== "all" ? (filter.replayStatus as BtFilter) : "all";
  const activeResultOpt = resultOptions.find((o) => o.id === activeResult);
  const activeWindow = filter.replayWindow && filter.replayWindow !== "all" ? filter.replayWindow : "all";
  const activeWindowOpt = windowOptions.find((o) => o.id === activeWindow);

  return (
    <div
      ref={barRef}
      role="region"
      aria-label="Analytics filters"
      className="ap-glass relative z-30 flex flex-wrap items-center justify-between gap-2 rounded-[28px] p-1.5 sm:rounded-full sm:pr-2"
    >
      {/* Left: Time-window segmented pill + compact dropdown pills */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Segmented Time-Window Pill */}
        <div
          role="tablist"
          aria-label="Time window"
          className="inline-flex items-center rounded-full bg-ink/[0.06] p-[3px]"
        >
          {WINDOW_OPTIONS.map((opt) => {
            const active = filter.window === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (filter.window !== opt.id) {
                    haptic.selection();
                    onChange({ ...filter, window: opt.id });
                  }
                }}
                className={cn(
                  "relative isolate h-9 rounded-full px-3.5 text-[13px] font-semibold",
                  active ? "text-on-gold" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="progress-window-pill"
                    transition={
                      reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }
                    }
                    className="ap-thumb"
                  />
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Instrument Dropdown */}
        <FilterPillDropdown
          label="Instrument"
          ariaLabel="Filter by instrument"
          value={activeSymbol}
          displayValue={activeSymbol === "all" ? "Instrument" : activeSymbol}
          options={symbolOptions}
          open={openMenu === "symbol"}
          onToggle={() => setOpenMenu((m) => (m === "symbol" ? null : "symbol"))}
          onSelect={(val) => {
            haptic.selection();
            onChange({ ...filter, symbol: val });
            setOpenMenu(null);
          }}
        />

        {/* Side Dropdown */}
        <FilterPillDropdown
          label="Side"
          ariaLabel="Filter by side"
          value={activeSide}
          displayValue={
            activeSide === "all" ? "Side" : activeSide === "long" ? "Long" : "Short"
          }
          options={SIDE_OPTIONS}
          open={openMenu === "side"}
          onToggle={() => setOpenMenu((m) => (m === "side" ? null : "side"))}
          onSelect={(val) => {
            haptic.selection();
            onChange({ ...filter, side: val as "all" | "long" | "short" });
            setOpenMenu(null);
          }}
        />

        {/* Session Dropdown */}
        <FilterPillDropdown
          label="Session"
          ariaLabel="Filter by session"
          value={activeSession}
          displayValue={activeSession === "all" ? "Session" : activeSession}
          options={sessionOptions}
          open={openMenu === "session"}
          onToggle={() => setOpenMenu((m) => (m === "session" ? null : "session"))}
          onSelect={(val) => {
            haptic.selection();
            onChange({ ...filter, session: val });
            setOpenMenu(null);
          }}
        />

        {/* Strategy Dropdown */}
        {strategyOptions.length > 2 && (
          <FilterPillDropdown
            label="Strategy"
            ariaLabel="Filter by strategy"
            value={activeStrategy}
            displayValue={
              activeStrategy === "all"
                ? "Strategy"
                : activeStrategyOpt?.label ?? activeStrategy
            }
            displayColor={activeStrategy !== "all" ? activeStrategyOpt?.color : undefined}
            options={strategyOptions}
            open={openMenu === "strategy"}
            onToggle={() => setOpenMenu((m) => (m === "strategy" ? null : "strategy"))}
            onSelect={(val) => {
              haptic.selection();
              onChange({ ...filter, strategy: val });
              setOpenMenu(null);
            }}
          />
        )}

        {/* Firm Dropdown */}
        {firmOptions.length > 2 && (
          <FilterPillDropdown
            label="Firm"
            ariaLabel="Filter by prop firm"
            value={activeFirm}
            displayValue={
              activeFirm === "all" ? "Firm" : activeFirmOpt?.label ?? activeFirm
            }
            options={firmOptions}
            open={openMenu === "firm"}
            onToggle={() => setOpenMenu((m) => (m === "firm" ? null : "firm"))}
            onSelect={(val) => {
              haptic.selection();
              onChange({ ...filter, firm: val });
              setOpenMenu(null);
            }}
          />
        )}

        {/* Challenge Result Dropdown */}
        {replaySessions.length > 0 && (
          <FilterPillDropdown
            label="Result"
            ariaLabel="Filter replays by challenge result"
            value={activeResult}
            displayValue={
              activeResult === "all" ? "Result" : activeResultOpt?.label ?? activeResult
            }
            options={resultOptions}
            open={openMenu === "result"}
            onToggle={() => setOpenMenu((m) => (m === "result" ? null : "result"))}
            onSelect={(val) => {
              haptic.selection();
              onChange({ ...filter, replayStatus: val });
              setOpenMenu(null);
            }}
          />
        )}

        {/* Replay Time Window Dropdown */}
        {windowOptions.length > 2 && (
          <FilterPillDropdown
            label="Replay window"
            ariaLabel="Filter replays by daily window"
            value={activeWindow}
            displayValue={
              activeWindow === "all" ? "Window" : activeWindowOpt?.label ?? activeWindow
            }
            options={windowOptions}
            open={openMenu === "rwin"}
            onToggle={() => setOpenMenu((m) => (m === "rwin" ? null : "rwin"))}
            onSelect={(val) => {
              haptic.selection();
              onChange({ ...filter, replayWindow: val });
              setOpenMenu(null);
            }}
          />
        )}
      </div>

      {/* Right: Filtered trade count + 1-click Reset pill */}
      <AnimatePresence initial={false}>
        {filtered && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.18, ease: EASE_IOS }}
            className="flex items-center gap-2"
          >
            <span className="num hidden text-[12px] text-faint sm:inline">
              {filteredCount} / {entries.length}
            </span>
            <motion.button
              type="button"
              whileTap={reduce ? undefined : { scale: 0.96 }}
              onClick={() => {
                haptic.selection();
                setOpenMenu(null);
                onReset();
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[13px] font-semibold text-muted transition-colors hover:border-gold/45 hover:text-ink"
            >
              <XIcon className="h-3.5 w-3.5" />
              <span>Reset</span>
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function FilterPillDropdown({
  label,
  ariaLabel,
  value,
  displayValue,
  displayColor,
  options,
  open,
  onToggle,
  onSelect,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  displayValue: string;
  displayColor?: string;
  options: DropdownOption[];
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const reduce = useReducedMotion();
  const active = value !== "all";

  return (
    <div className="relative">
      <motion.button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-on={active ? "true" : undefined}
        whileTap={reduce ? undefined : { scale: 0.96 }}
        onClick={onToggle}
        className={cn(
          "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-medium transition-colors",
          active
            ? "border-gold-strong bg-gold-strong text-on-gold shadow-xs"
            : open
              ? "border-line-strong bg-raised text-ink shadow-xs"
              : "border-transparent bg-ink/[0.06] text-muted hover:bg-ink/[0.09] hover:text-ink",
        )}
      >
        {displayColor && (
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: displayColor }}
          />
        )}
        <span className="max-w-[120px] truncate">{displayValue}</span>
        <ChevronDownIcon
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-[var(--ease-ios)]",
            active ? "text-on-gold/80" : "text-faint",
            open && "rotate-180",
          )}
        />
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            aria-label={label}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
            transition={{ duration: 0.18, ease: EASE_IOS }}
            className="ap-menu absolute left-0 top-[calc(100%+10px)] z-30 max-h-64 min-w-[200px] overflow-y-auto p-2"
          >
            {options.map((opt) => {
              const selected = value === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onSelect(opt.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-full px-4 py-2.5 text-left text-[14px] font-medium",
                    selected
                      ? "bg-raised text-ink font-semibold"
                      : "text-ink/85 hover:bg-ink/[0.06] hover:text-ink",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {opt.color && (
                      <span
                        aria-hidden
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: opt.color }}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {selected && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-gold" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { currencySymbol, formatMoney } from "@/lib/format";
import { Collapse, FLOW_EASE } from "@/components/journal/flow-ui";
import { useApp } from "@/lib/store";
import { haptic } from "@/lib/haptics";
import { nyDateKey } from "@/lib/tz";
import { formatAutoReplayName } from "@/lib/strategies";
import { instrumentBySymbol } from "@/lib/backtesting/instruments";
import {
  DEFAULT_MIN_DATE,
  FULL_MONTHS,
  clampYearMonth,
  parseYmdParts,
  shiftDateByMonths,
  stepCalendarDay,
} from "@/lib/backtesting/calendar-dates";
import { InstrumentPicker } from "@/components/backtesting/instrument-picker";
import { StrategySelector } from "@/components/backtesting/strategy-selector";
import { TimeWindowEditor } from "@/components/backtesting/time-window-editor";
import { WheelColumn, type WheelOption } from "@/components/backtesting/wheel-picker";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/ui/icons";
import {
  firmMetaById,
  presetById,
  presetsForFirm,
  type PropPreset,
} from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { PropFirmPickerModal } from "@/components/lab/prop-firm-picker";
import {
  fetchAndApplyPropRefresh,
  usePropRulesRevision,
} from "@/components/lab/use-prop-rules-refresh";
import { getFirmStageConsistency } from "@/lib/prop-refresh";
import {
  buildBacktestPlans,
  drawdownTypeLabel,
  formatMaxContractsDisplay,
  instrumentScopeForPropFirm,
  loadLastPropSelection,
  propMarketForInstruments,
  propRulesFromPreset,
  reconcileSymbolsForFirmScope,
  saveLastPropSelection,
} from "@/lib/backtesting/prop-challenge";
import {
  DEFAULT_DAILY_WINDOW,
  countTradingDaysInclusive,
  formatTimeWindowFooter,
  loadDraftDailyWindow,
  resolvePeriodForWindowUtc,
  saveDraftDailyWindow,
  validateDailyWindow,
} from "@/lib/backtesting/time-window";
import type { TrailingBasis } from "@/lib/types";
import {
  validateBacktestConfig,
  type ConfigValidationError,
} from "@/lib/backtesting/sessions";
import type {
  AccountType,
  BacktestConfig,
  DailyTimeWindow,
  DrawdownMode,
  Timeframe,
} from "@/lib/backtesting/types";
import { useBacktest } from "@/lib/backtesting/store";

const TIMEFRAME: Timeframe = "1m";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const MONTH_FMT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const DAY_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const DAY_NO_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const LONG_FMT = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const toUtc = (key: string) => new Date(`${key}T00:00:00Z`);
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

function lastTradingDay(): string {
  const d = toUtc(nyDateKey(new Date()));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d.toISOString().slice(0, 10);
}

function SectionHeading({ children }: { children: string }) {
  return (
    <h2 className="text-[12px] font-medium tracking-[-0.005em] text-[var(--eb-text-secondary)]">
      {children}
    </h2>
  );
}

function FieldLabel({
  children,
  htmlFor,
}: {
  children: string;
  htmlFor?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[12px] font-medium text-[var(--eb-text-secondary)]"
    >
      {children}
    </label>
  );
}

function ApplePillSelect<T extends string>({
  value,
  onChange,
  options,
  label,
  layoutId,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { id: T; label: string }[];
  label: string;
  layoutId: string;
}) {
  if (options.length <= 4) {
    return (
      <SegmentedControl
        layoutId={layoutId}
        label={label}
        compact
        value={value}
        onChange={onChange}
        options={options}
      />
    );
  }
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => {
              haptic.selection();
              onChange(o.id);
            }}
            className={cn(
              "eb-interactive eb-focus-ring inline-flex min-h-[34px] items-center justify-center rounded-full px-3.5 text-[12.5px] font-medium tracking-[-0.01em] whitespace-nowrap transition-all",
              on
                ? "bg-[var(--eb-bg-elevated)] text-[var(--eb-text-primary)] shadow-[0_1px_4px_rgba(0,0,0,0.28)] ring-1 ring-inset ring-[var(--eb-accent)]/55"
                : "bg-[var(--eb-bg-fill)] text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  layoutId,
  compact = false,
  scrollable = false,
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { id: T; label: string }[];
  label: string;
  layoutId: string;
  compact?: boolean;
  scrollable?: boolean;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <LayoutGroup id={layoutId}>
      <div
        role="tablist"
        aria-label={label}
        className={cn(
          "inline-flex items-center rounded-full bg-[var(--eb-bg-fill)] p-1",
          scrollable
            ? "max-w-full flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "w-full",
          className,
        )}
      >
        {options.map((o) => {
          const on = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                haptic.selection();
                onChange(o.id);
              }}
              className={cn(
                "eb-interactive eb-focus-ring relative z-10 flex items-center justify-center rounded-full font-medium tracking-[-0.01em] whitespace-nowrap",
                scrollable ? "shrink-0" : "flex-1",
                compact ? "min-h-[34px] px-3 text-[12.5px]" : "min-h-[38px] px-3 text-[13px]",
                on
                  ? "text-[var(--eb-text-primary)]"
                  : "text-[var(--eb-text-secondary)] hover:text-[var(--eb-text-primary)]",
              )}
            >
              {on && (
                <motion.span
                  layoutId={`${layoutId}-pill`}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }
                  }
                  className="absolute inset-0 -z-10 rounded-full bg-[var(--eb-bg-elevated)] shadow-[0_1px_4px_rgba(0,0,0,0.28)]"
                />
              )}
              {o.label}
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

/**
 * Single-entry calendar with custom iOS Month/Year scroll-snap wheel popover,
 * hover range band preview, keyboard navigation, and exact week-row fit (no dead bottom row).
 */
function RangeCalendar({
  from,
  to,
  anchored,
  min,
  max,
  todayKey,
  onPick,
}: {
  from: string;
  to: string;
  anchored: boolean;
  min: string;
  max: string;
  todayKey: string;
  onPick: (day: string) => void;
}) {
  const minP = parseYmdParts(min) ?? { y: 2010, m: 0, d: 1 };
  const maxP = parseYmdParts(max) ?? { y: 2026, m: 11, d: 31 };
  const todayP = parseYmdParts(todayKey) ?? maxP;

  const initialSeed = clampYearMonth(
    Number((to || from || max).slice(0, 4)),
    Number((to || from || max).slice(5, 7)) - 1,
    min,
    max,
  );

  const [view, setView] = useState(initialSeed);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [focusedDay, setFocusedDay] = useState<string>(from || max);
  const [pendingFocusDay, setPendingFocusDay] = useState<string | null>(null);

  const headerAnchorRef = useRef<HTMLDivElement>(null);
  const dayButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    setView((v) => clampYearMonth(v.y, v.m, min, max));
  }, [min, max]);

  useEffect(() => {
    if (!anchored) setHoverDay(null);
  }, [anchored]);

  useEffect(() => {
    if (!pendingFocusDay) return;
    const frame = requestAnimationFrame(() => {
      dayButtonRefs.current[pendingFocusDay]?.focus();
      setPendingFocusDay(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingFocusDay, view]);

  useEffect(() => {
    if (!wheelOpen) return;
    const onDown = (e: MouseEvent) => {
      if (headerAnchorRef.current && !headerAnchorRef.current.contains(e.target as Node)) {
        setWheelOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setWheelOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [wheelOpen]);

  const atMax = view.y > maxP.y || (view.y === maxP.y && view.m >= maxP.m);
  const atMin = view.y < minP.y || (view.y === minP.y && view.m <= minP.m);

  // Size grid strictly to exact week rows present in this month (5 or 6 rows, zero dead bottom space).
  const lead = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const weekRows = Math.ceil((lead + days) / 7);
  const cells: (number | null)[] = [
    ...Array(lead).fill(null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length < weekRows * 7) cells.push(null);

  const moveMonth = (delta: number) => {
    setView((v) => clampYearMonth(v.y, v.m + delta, min, max));
  };

  const monthOptions = useMemo<WheelOption<number>[]>(
    () =>
      FULL_MONTHS.map((label, mIdx) => {
        const disabled =
          (view.y === minP.y && mIdx < minP.m) ||
          (view.y === maxP.y && mIdx > maxP.m);
        return {
          value: mIdx,
          label,
          disabled,
          searchKey: String(mIdx + 1).padStart(2, "0"),
        };
      }),
    [view.y, minP.y, minP.m, maxP.y, maxP.m],
  );

  const yearOptions = useMemo<WheelOption<number>[]>(() => {
    const out: WheelOption<number>[] = [];
    for (let y = minP.y; y <= maxP.y; y += 1) {
      out.push({ value: y, label: String(y), searchKey: String(y) });
    }
    return out;
  }, [minP.y, maxP.y]);

  const effectiveRange = useMemo(() => {
    if (anchored && from && hoverDay) {
      return hoverDay < from ? [hoverDay, from] : [from, hoverDay];
    }
    if (from && to) {
      return to < from ? [to, from] : [from, to];
    }
    return null;
  }, [anchored, from, to, hoverDay]);

  const viewTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] as const };

  function handleCalendarKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (wheelOpen) return;
    if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const delta = (e.key === "PageDown" ? 1 : -1) * (e.shiftKey ? 12 : 1);
      const base =
        focusedDay && parseYmdParts(focusedDay)
          ? focusedDay
          : ymd(view.y, view.m, 1);
      const nextKey = shiftDateByMonths(base, delta, min, max);
      if (nextKey) {
        const np = parseYmdParts(nextKey);
        if (np) {
          setView({ y: np.y, m: np.m });
          setFocusedDay(nextKey);
          setPendingFocusDay(nextKey);
        }
      }
      return;
    }

    if (!(e.target as HTMLElement | null)?.closest('[data-cal-day-grid="true"]')) return;

    let dayDelta = 0;
    if (e.key === "ArrowRight") dayDelta = 1;
    else if (e.key === "ArrowLeft") dayDelta = -1;
    else if (e.key === "ArrowDown") dayDelta = 7;
    else if (e.key === "ArrowUp") dayDelta = -7;
    if (dayDelta === 0) return;

    e.preventDefault();
    const fallbackStart =
      from && from.startsWith(`${view.y}-${pad(view.m + 1)}`)
        ? from
        : ymd(view.y, view.m, 1);
    const seedKey = focusedDay || fallbackStart;
    const nextKey = stepCalendarDay(seedKey, dayDelta, min, max);
    if (!nextKey) return;
    const np = parseYmdParts(nextKey);
    if (!np) return;
    if (np.y !== view.y || np.m !== view.m) {
      setView({ y: np.y, m: np.m });
    }
    setFocusedDay(nextKey);
    setPendingFocusDay(nextKey);
    if (anchored) setHoverDay(nextKey);
  }

  return (
    <div
      onKeyDown={handleCalendarKeyDown}
      className="rounded-[20px] bg-[var(--eb-bg-fill)] p-6"
    >
      {/* Header: Month/Year custom wheel trigger on left + prev/next arrows on right */}
      <div className="relative mb-2 flex items-center justify-between gap-2">
        <div ref={headerAnchorRef} className="relative">
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              setWheelOpen((o) => !o);
            }}
            aria-expanded={wheelOpen}
            aria-haspopup="dialog"
            aria-label={`Choose month and year, currently ${MONTH_FMT.format(new Date(Date.UTC(view.y, view.m, 1)))}`}
            className="eb-interactive eb-focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2.5 text-[15px] font-semibold tracking-[-0.01em] text-[var(--eb-text-primary)] hover:bg-[var(--eb-bg-fill-hover)]"
          >
            <span>{MONTH_FMT.format(new Date(Date.UTC(view.y, view.m, 1)))}</span>
            <ChevronDownIcon
              className={cn(
                "h-4 w-4 text-[var(--eb-text-secondary)] transition-transform duration-200",
                wheelOpen && "rotate-180 text-[var(--eb-accent)]",
              )}
              strokeWidth={1.5}
            />
          </button>

          {wheelOpen && (
            <div
              role="dialog"
              aria-label="Month and year picker"
              className="eb-popover-in absolute left-0 top-[calc(100%+8px)] z-50 w-[min(304px,calc(100vw-48px))] rounded-[20px] bg-[var(--eb-bg-elevated)]/94 p-3 shadow-[var(--eb-shadow-popover)] ring-1 ring-inset ring-[var(--eb-hairline-strong)] backdrop-blur-2xl"
            >
              <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-2">
                <WheelColumn
                  ariaLabel="Month"
                  options={monthOptions}
                  value={view.m}
                  align="left"
                  onChange={(nextM) =>
                    setView((v) => clampYearMonth(v.y, Number(nextM), min, max))
                  }
                  onConfirm={() => setWheelOpen(false)}
                  onClose={() => setWheelOpen(false)}
                />
                <WheelColumn
                  ariaLabel="Year"
                  options={yearOptions}
                  value={view.y}
                  numeric
                  onChange={(nextY) =>
                    setView((v) => clampYearMonth(Number(nextY), v.m, min, max))
                  }
                  onConfirm={() => setWheelOpen(false)}
                  onClose={() => setWheelOpen(false)}
                />
              </div>

              <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--eb-hairline)] pt-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    const clamped = clampYearMonth(todayP.y, todayP.m, min, max);
                    setView(clamped);
                    setWheelOpen(false);
                  }}
                  className="eb-interactive eb-focus-ring min-h-[36px] rounded-full px-4 text-[13px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)]"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    setWheelOpen(false);
                  }}
                  className="eb-interactive eb-focus-ring min-h-[36px] rounded-full bg-[var(--eb-accent)] px-4 text-[13px] font-semibold text-[var(--eb-on-accent)] hover:bg-[var(--eb-accent-bright)]"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous month"
            disabled={atMin}
            onClick={() => {
              haptic.selection();
              moveMonth(-1);
            }}
            className="eb-interactive eb-focus-ring grid h-11 w-11 place-items-center rounded-full text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)] disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronLeftIcon className="h-[18px] w-[18px]" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={atMax}
            onClick={() => {
              haptic.selection();
              moveMonth(1);
            }}
            className="eb-interactive eb-focus-ring grid h-11 w-11 place-items-center rounded-full text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)] disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronRightIcon className="h-[18px] w-[18px]" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Day Grid */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`day-${view.y}-${view.m}`}
          initial={reducedMotion ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0, scale: 0.98 }}
          transition={viewTransition}
        >
          <div className="grid grid-cols-7 pb-0.5">
            {WEEKDAYS.map((w, i) => (
              <span
                key={i}
                className="py-1 text-center text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]"
              >
                {w}
              </span>
            ))}
          </div>

          <div
            role="grid"
            data-cal-day-grid="true"
            aria-label={MONTH_FMT.format(new Date(Date.UTC(view.y, view.m, 1)))}
            onMouseLeave={() => {
              if (anchored) setHoverDay(null);
            }}
            className="grid grid-cols-7 gap-y-0.5"
          >
            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} className="h-[44px]" />;
              const key = ymd(view.y, view.m, d);
              const dow = (lead + d - 1) % 7;
              const isDisabled = dow > 4 || key < min || key > max;
              const rStart = effectiveRange ? effectiveRange[0] : from;
              const rEnd = effectiveRange ? effectiveRange[1] : to;
              const isStart = key === rStart;
              const isEnd = key === rEnd;
              const isSelected = (key === from || key === to) && (!anchored || key === from);
              const isPreviewEnd = Boolean(anchored && hoverDay && key === hoverDay && !isDisabled);
              const hasMultiRange = Boolean(rStart && rEnd && rStart !== rEnd);
              const inRange = hasMultiRange && key >= rStart && key <= rEnd;
              const isMid = inRange && !isStart && !isEnd;
              const isToday = key === todayKey;

              return (
                <div key={key} className="relative flex items-center justify-center">
                  {isMid && (
                    <span
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute inset-y-0.5 inset-x-0 bg-[var(--eb-accent-band)]",
                        dow === 0 && "rounded-l-full",
                        dow === 6 && "rounded-r-full",
                      )}
                    />
                  )}
                  {inRange && isStart && dow !== 6 && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0.5 left-1/2 right-0 bg-[var(--eb-accent-band)]"
                    />
                  )}
                  {inRange && isEnd && dow !== 0 && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0.5 left-0 right-1/2 bg-[var(--eb-accent-band)]"
                    />
                  )}

                  <button
                    ref={(el) => {
                      dayButtonRefs.current[key] = el;
                    }}
                    type="button"
                    disabled={isDisabled}
                    aria-label={LONG_FMT.format(toUtc(key))}
                    aria-pressed={isSelected}
                    onFocus={() => {
                      setFocusedDay(key);
                      if (anchored && !isDisabled) setHoverDay(key);
                    }}
                    onMouseEnter={() => {
                      if (anchored && !isDisabled) setHoverDay(key);
                    }}
                    onClick={() => {
                      haptic.selection();
                      setFocusedDay(key);
                      onPick(key);
                    }}
                    className={cn(
                      "eb-interactive eb-focus-ring relative z-10 grid h-[44px] w-[44px] place-items-center rounded-full text-[13.5px] tabular-nums",
                      isSelected
                        ? "bg-[color-mix(in_srgb,var(--eb-accent)_26%,transparent)] font-semibold text-[var(--eb-text-primary)] ring-1 ring-inset ring-[var(--eb-accent)]"
                        : isPreviewEnd
                          ? "bg-[var(--eb-accent-tint)] font-medium text-[var(--eb-text-primary)]"
                          : isDisabled
                            ? "cursor-default font-normal text-[var(--eb-text-tertiary)] opacity-45"
                            : "font-normal text-[var(--eb-text-primary)] hover:bg-[var(--eb-bg-fill-hover)]",
                      !isSelected &&
                        isToday &&
                        "ring-1 ring-inset ring-[var(--eb-hairline-strong)]",
                    )}
                  >
                    {d}
                  </button>
                </div>
              );
            })}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default function CreateBacktestPage() {
  const router = useRouter();
  const settings = useApp((s) => s.settings);
  const setups = settings.playbook ?? [];
  const initSession = useBacktest((s) => s.initSession);
  const saveSession = useBacktest((s) => s.saveSession);

  const sym = currencySymbol(settings.currency);
  const todayKey = useMemo(() => nyDateKey(new Date()), []);
  const maxDay = useMemo(lastTradingDay, []);
  const reduce = useReducedMotion();

  const [replayName, setReplayName] = useState("");
  const [strategyId, setStrategyId] = useState<string | null>(null);
  const [instruments, setInstruments] = useState<string[]>(["NQ"]);

  // Pre-select setup & primary instrument when deep-linked from Playbook (/backtesting/create?setup=<id>)
  const prefilledSetupRef = useRef(false);
  useEffect(() => {
    if (prefilledSetupRef.current || setups.length === 0 || typeof window === "undefined") return;
    const setupParam = new URLSearchParams(window.location.search).get("setup");
    if (!setupParam) return;
    const matched = setups.find((s) => s.id === setupParam);
    if (!matched) return;
    prefilledSetupRef.current = true;
    setStrategyId(matched.id);
    const firstValid = (matched.instruments ?? []).find((sym) => Boolean(instrumentBySymbol(sym)));
    if (firstValid) setInstruments([firstValid]);
  }, [setups]);

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [anchored, setAnchored] = useState(false);
  const [dailyWindow, setDailyWindow] = useState<DailyTimeWindow>({ ...DEFAULT_DAILY_WINDOW });

  // Restore saved time window within the same browser visit.
  useEffect(() => {
    const saved = loadDraftDailyWindow();
    if (saved) setDailyWindow(saved);
  }, []);

  const handleDailyWindowChange = (next: DailyTimeWindow) => {
    setDailyWindow(next);
    saveDraftDailyWindow(next);
  };
  const [earliestBySymbol, setEarliestBySymbol] = useState<Record<string, string>>({});

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/market-data/catalog", { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { earliestDates?: Record<string, string> } | null) => {
        if (!ctrl.signal.aborted && data?.earliestDates) {
          setEarliestBySymbol(data.earliestDates);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  const minDate = useMemo(() => {
    const primary = instruments[0];
    if (!primary) return DEFAULT_MIN_DATE;
    const spec = instrumentBySymbol(primary);
    const providerKey = (spec?.providerSymbol ?? primary).toUpperCase();
    const candidate =
      earliestBySymbol[providerKey] ?? earliestBySymbol[primary.toUpperCase()];
    if (candidate && parseYmdParts(candidate) && candidate <= maxDay) {
      return candidate;
    }
    return DEFAULT_MIN_DATE;
  }, [instruments, earliestBySymbol, maxDay]);

  const [accountType, setAccountType] = useState<AccountType>("personal");
  const [startingBalance, setStartingBalance] = useState(
    String(settings.startingEquity || 50000),
  );

  // Prop firm & preset state (reuses Trading Lab canonical catalog)
  const [firmPickerOpen, setFirmPickerOpen] = useState(false);
  const [propFirmId, setPropFirmId] = useState<string | null>(null);
  const [propPlanKey, setPropPlanKey] = useState<string>("");
  const [propPresetId, setPropPresetId] = useState<string | null>(null);

  // Guided sequence + edit state for Prop right column
  const [editingSetup, setEditingSetup] = useState(false);
  const [stepDoneInstrument, setStepDoneInstrument] = useState(true);
  const [customizingRules, setCustomizingRules] = useState(false);

  // Rule values (populated from selected prop preset; customizable)
  const [profitTarget, setProfitTarget] = useState("3000");
  const [maxDrawdown, setMaxDrawdown] = useState("2500");
  const [drawdownMode, setDrawdownMode] = useState<DrawdownMode>("trailing");
  const [trailingBasis, setTrailingBasis] = useState<TrailingBasis>("eod");
  const [dailyLossLimit, setDailyLossLimit] = useState("");
  const [maxContracts, setMaxContracts] = useState("");
  const [consistencyEnabled, setConsistencyEnabled] = useState(false);
  const [consistencyPct, setConsistencyPct] = useState("30");
  const [minTradingDays, setMinTradingDays] = useState("");

  const [errors, setErrors] = useState<ConfigValidationError[]>([]);
  const [creating, setCreating] = useState(false);

  const existingChallenges = settings.challenges ?? [];
  const { revision: propRulesRevision, refreshState } = usePropRulesRevision();
  const [syncingFirmRules, setSyncingFirmRules] = useState(false);
  const propScope = useMemo(() => propMarketForInstruments(instruments), [instruments]);
  const selectedFirmMeta = useMemo(
    () => firmMetaById(propFirmId),
    [propFirmId, propRulesRevision],
  );
  const backtestPlans = useMemo(
    () => (propFirmId ? buildBacktestPlans(propFirmId) : []),
    [propFirmId, propRulesRevision],
  );
  const activePlan = useMemo(
    () => backtestPlans.find((p) => p.key === propPlanKey) ?? backtestPlans[0] ?? null,
    [backtestPlans, propPlanKey],
  );
  const sizePresets = useMemo<PropPreset[]>(
    () => activePlan?.presets ?? [],
    [activePlan],
  );
  const selectedPreset = useMemo(
    () => presetById(propPresetId) ?? sizePresets.find((p) => p.id === propPresetId) ?? null,
    [propPresetId, sizePresets, propRulesRevision],
  );
  const basePresetRules = useMemo(
    () => (selectedPreset ? propRulesFromPreset(selectedPreset) : null),
    [selectedPreset],
  );
  const stageConsistency = useMemo(
    () =>
      propFirmId
        ? getFirmStageConsistency(propFirmId, refreshState?.firmLiveInfo?.[propFirmId])
        : null,
    [propFirmId, refreshState, propRulesRevision],
  );
  const activePropMarket: PropPreset["market"] | null =
    selectedPreset?.market ?? activePlan?.presets[0]?.market ?? null;
  const firmInstrumentScope = useMemo(
    () =>
      accountType === "prop" && propFirmId
        ? instrumentScopeForPropFirm(propFirmId, activePropMarket)
        : null,
    [accountType, propFirmId, activePropMarket, propRulesRevision],
  );

  const hasInstrument = instruments.length > 0;
  const propFullyChosen =
    accountType === "prop" && Boolean(selectedFirmMeta) && Boolean(selectedPreset);
  // End state: ONLY the Rules card remains once setup is complete and not editing.
  const propEndState = propFullyChosen && hasInstrument && !editingSetup;

  function reconcileInstrumentsForFirm(
    firmId: string,
    market?: PropPreset["market"] | null,
  ): boolean {
    const scope = instrumentScopeForPropFirm(firmId, market);
    if (!scope) return instruments.length > 0;

    const next = reconcileSymbolsForFirmScope(instruments, scope);
    const changed =
      next.length !== instruments.length || next.some((s, i) => s !== instruments[i]);
    if (changed) {
      setInstruments(next);
      setErrors((e) => e.filter((x) => x.field !== "instruments"));
    }
    if (next.length === 0) {
      setStepDoneInstrument(false);
      return false;
    }
    return true;
  }

  function loadRulesFromPreset(preset: PropPreset) {
    const r = propRulesFromPreset(preset);
    setStartingBalance(String(preset.startingBalance));
    setProfitTarget(r.profitTarget != null ? String(r.profitTarget) : "");
    setMaxDrawdown(String(r.maxDrawdown));
    setDrawdownMode(r.drawdownMode);
    setTrailingBasis(r.trailingBasis ?? "eod");
    setDailyLossLimit(r.dailyLossLimit != null ? String(r.dailyLossLimit) : "");
    setMaxContracts(r.maxContracts != null ? String(r.maxContracts) : "");
    setConsistencyEnabled(Boolean(r.consistencyRule?.enabled));
    setConsistencyPct(
      r.consistencyRule?.maxDailyProfitPct != null
        ? String(r.consistencyRule.maxDailyProfitPct)
        : "30",
    );
    setMinTradingDays(r.minTradingDays != null ? String(r.minTradingDays) : "");
    setCustomizingRules(false);
  }

  function pickPreset(preset: PropPreset, collapseAfter = true) {
    setPropFirmId(preset.firmId);
    setPropPresetId(preset.id);
    loadRulesFromPreset(preset);
    saveLastPropSelection({ firmId: preset.firmId, presetId: preset.id });
    setErrors((e) => e.filter((x) => !x.field.startsWith("propRules")));
    if (collapseAfter) {
      setStepDoneInstrument(true);
      setEditingSetup(false);
    }
  }

  function handleSelectFirm(
    firmId: string,
    opts?: { preferredPresetId?: string | null; collapseAfter?: boolean; requireSizePick?: boolean },
  ) {
    const plans = buildBacktestPlans(firmId);
    const allFirmPresets = plans.flatMap((pl) => pl.presets);
    const preferred =
      (opts?.preferredPresetId
        ? allFirmPresets.find((p) => p.id === opts.preferredPresetId)
        : undefined) ??
      allFirmPresets.find((p) => p.startingBalance === 50000 && p.accountKind === "evaluation") ??
      allFirmPresets.find((p) => p.accountKind === "evaluation") ??
      allFirmPresets[0];

    const targetMarket = preferred?.market ?? plans[0]?.presets[0]?.market ?? null;
    const stillHasValidInstrument = reconcileInstrumentsForFirm(firmId, targetMarket);

    setPropFirmId(firmId);
    if (preferred && plans.length > 0) {
      const plan =
        plans.find((pl) => pl.presets.some((p) => p.id === preferred.id)) ?? plans[0];
      setPropPlanKey(plan.key);

      if (opts?.requireSizePick) {
        // Leave Plan & Size visible until the user explicitly clicks a Size pill
        setPropPresetId(null);
      } else {
        pickPreset(preferred, (opts?.collapseAfter ?? true) && stillHasValidInstrument);
      }
    } else {
      setPropPresetId(null);
    }
  }

  // New sessions start fresh without pre-filling previous prop firm, size, or rules.

  // Allow picking any prop firm (Futures, Forex/CFD, or Perps) without silently clearing it.

  const selectedStrategy = useMemo(
    () => (strategyId ? setups.find((s) => s.id === strategyId) ?? null : null),
    [setups, strategyId],
  );
  const errorFor = (field: string) => errors.find((e) => e.field === field)?.message;
  const hasRange = Boolean(fromDate && toDate) && !anchored;
  const tradingDaysCount = useMemo(
    () => (hasRange ? countTradingDaysInclusive(fromDate, toDate) : 0),
    [hasRange, fromDate, toDate],
  );
  const windowValidationError = useMemo(() => validateDailyWindow(dailyWindow), [dailyWindow]);

  function pickDay(day: string) {
    setErrors((e) => e.filter((x) => x.field !== "period"));
    if (!anchored) {
      setFromDate(day);
      setToDate("");
      setAnchored(true);
    } else {
      const [a, b] = day < fromDate ? [day, fromDate] : [fromDate, day];
      setFromDate(a);
      setToDate(b);
      setAnchored(false);
    }
  }

  function clearDateRange() {
    haptic.selection();
    setFromDate("");
    setToDate("");
    setAnchored(false);
    setErrors((e) => e.filter((x) => x.field !== "period"));
  }

  const resolvedName = useMemo(() => {
    const manual = replayName.trim();
    if (manual) return manual;
    if (hasRange) return formatAutoReplayName(instruments, fromDate, toDate);
    return `${instruments[0] || "Replay"} replay`;
  }, [replayName, hasRange, instruments, fromDate, toDate]);

  // Edited state checks per tile
  const editedStarting = Boolean(
    selectedPreset && Number(startingBalance) !== selectedPreset.startingBalance,
  );
  const editedProfitTarget = Boolean(
    basePresetRules &&
      (profitTarget ? Number(profitTarget) : null) !== (basePresetRules.profitTarget ?? null),
  );
  const editedDrawdown = Boolean(
    basePresetRules &&
      (Number(maxDrawdown) !== basePresetRules.maxDrawdown ||
        drawdownMode !== basePresetRules.drawdownMode ||
        (drawdownMode === "trailing" &&
          trailingBasis !== (basePresetRules.trailingBasis ?? "eod"))),
  );
  const editedDailyLoss = Boolean(
    basePresetRules &&
      (dailyLossLimit ? Number(dailyLossLimit) : null) !== (basePresetRules.dailyLossLimit ?? null),
  );
  const editedMaxContracts = Boolean(
    basePresetRules &&
      (maxContracts ? Number(maxContracts) : null) !== (basePresetRules.maxContracts ?? null),
  );
  const editedMinDays = Boolean(
    basePresetRules &&
      (minTradingDays ? Number(minTradingDays) : null) !== (basePresetRules.minTradingDays ?? null),
  );
  const editedConsistency = Boolean(
    basePresetRules &&
      (consistencyEnabled !== Boolean(basePresetRules.consistencyRule?.enabled) ||
        (consistencyEnabled &&
          Number(consistencyPct) !== (basePresetRules.consistencyRule?.maxDailyProfitPct ?? 30))),
  );
  const anyRuleEdited =
    editedStarting ||
    editedProfitTarget ||
    editedDrawdown ||
    editedDailyLoss ||
    editedMaxContracts ||
    editedMinDays ||
    editedConsistency;

  const config = useMemo<Partial<BacktestConfig>>(() => {
    const period = hasRange
      ? resolvePeriodForWindowUtc(fromDate, toDate, dailyWindow)
      : null;

    const propRulesPayload =
      accountType === "prop" && basePresetRules && selectedPreset
        ? {
            ...basePresetRules,
            maxDrawdown: Number(maxDrawdown) || 0,
            drawdownMode,
            trailingBasis: drawdownMode === "trailing" ? trailingBasis : null,
            dailyLossLimit: dailyLossLimit ? Number(dailyLossLimit) : null,
            profitTarget: profitTarget ? Number(profitTarget) : null,
            maxContracts: maxContracts ? Number(maxContracts) : null,
            minTradingDays: minTradingDays ? Number(minTradingDays) : null,
            consistencyRule: consistencyEnabled
              ? { enabled: true, maxDailyProfitPct: Number(consistencyPct) || 30 }
              : undefined,
            rulesCustomized: anyRuleEdited,
          }
        : undefined;

    return {
      sessionName: resolvedName,
      strategyId: selectedStrategy?.id ?? null,
      strategyName: selectedStrategy?.name ?? null,
      instruments,
      instrumentSymbol: instruments[0] || "NQ",
      dailyWindow,
      accountType,
      startingBalance: Number(startingBalance) || 0,
      currency: settings.currency,
      propRules: propRulesPayload,
      periodStartUtc: period?.startUtc,
      periodEndUtc: period?.endUtc,
      timeframe: TIMEFRAME,
    };
  }, [
    resolvedName,
    selectedStrategy,
    instruments,
    dailyWindow,
    accountType,
    startingBalance,
    settings.currency,
    basePresetRules,
    selectedPreset,
    profitTarget,
    maxDrawdown,
    drawdownMode,
    trailingBasis,
    dailyLossLimit,
    maxContracts,
    consistencyEnabled,
    consistencyPct,
    minTradingDays,
    anyRuleEdited,
    fromDate,
    toDate,
    hasRange,
  ]);

  const propReady = accountType !== "prop" || (Boolean(selectedFirmMeta) && Boolean(selectedPreset));
  const canStart = hasInstrument && hasRange && propReady && !windowValidationError && !creating;

  async function handleCreate() {
    if (!canStart) return;
    const found = validateBacktestConfig(config);
    if (instruments.length === 0) {
      found.push({ field: "instruments", message: "Choose an instrument" });
    }
    setErrors(found);
    if (found.length > 0) return;

    if (accountType === "prop" && selectedFirmMeta && selectedPreset) {
      saveLastPropSelection({ firmId: selectedFirmMeta.id, presetId: selectedPreset.id });
    }

    try {
      initSession(config as BacktestConfig);
      await saveSession();
      const id = useBacktest.getState().sessionId;
      if (!id) throw new Error("Missing session ID");
      router.push(`/backtesting/session?id=${id}`);
    } catch (err) {
      console.error("[Backtesting] Failed to create session:", err);
      setErrors([{ field: "form", message: "Could not save session. Please try again." }]);
    }
  }

  const onCreate = async () => {
    if (!canStart) return;
    setCreating(true);
    try {
      await handleCreate();
    } finally {
      setCreating(false);
    }
  };

  const onCreateRef = useRef(onCreate);
  onCreateRef.current = onCreate;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void onCreateRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const firstError = errors[0]?.message ?? windowValidationError ?? null;
  const rangeText = useMemo(() => {
    if (!hasRange) return "";
    if (fromDate === toDate) return DAY_FMT.format(toUtc(fromDate));
    const sameYear = fromDate.slice(0, 4) === toDate.slice(0, 4);
    const startFmt = sameYear ? DAY_NO_YEAR_FMT.format(toUtc(fromDate)) : DAY_FMT.format(toUtc(fromDate));
    return `${startFmt} – ${DAY_FMT.format(toUtc(toDate))}`;
  }, [hasRange, fromDate, toDate]);

  const windowFooterSeg = useMemo(() => formatTimeWindowFooter(dailyWindow), [dailyWindow]);

  const propHeaderSummary = useMemo(() => {
    if (!selectedFirmMeta) return "";
    const parts = [selectedFirmMeta.name];
    if (activePlan) parts.push(activePlan.label);
    else if (selectedPreset) parts.push(selectedPreset.planName);
    if (selectedPreset) parts.push(selectedPreset.sizeLabel);
    if (instruments.length > 0) parts.push(instruments.join(", "));
    return parts.join(" · ");
  }, [selectedFirmMeta, activePlan, selectedPreset, instruments]);

  const footerPropSegment = useMemo(() => {
    if (accountType !== "prop" || !selectedFirmMeta) return null;
    if (!selectedPreset) return selectedFirmMeta.name;
    const planLabel = activePlan?.label || selectedPreset.planName;
    const cleanSize = selectedPreset.sizeLabel.replace(/^\$/, "");
    return `${selectedFirmMeta.name} ${planLabel} ${cleanSize}`;
  }, [accountType, selectedFirmMeta, activePlan, selectedPreset]);

  const footerPrimaryText = useMemo(() => {
    if (firstError) return firstError;

    const chosenSegs: string[] = [];
    if (hasInstrument) chosenSegs.push(instruments.join(", "));
    if (footerPropSegment) chosenSegs.push(footerPropSegment);

    if (hasRange) {
      chosenSegs.push(rangeText);
      if (windowFooterSeg) chosenSegs.push(windowFooterSeg);
      chosenSegs.push(`${tradingDaysCount} ${tradingDaysCount === 1 ? "day" : "days"}`);
      return chosenSegs.join(" · ");
    }

    if (windowFooterSeg) chosenSegs.push(windowFooterSeg);

    const prompt = !hasInstrument
      ? "Choose an instrument"
      : anchored
        ? "Pick an end day"
        : accountType === "prop" && !selectedFirmMeta
          ? "Choose a firm to continue"
          : accountType === "prop" && !selectedPreset
            ? "Pick a size"
            : "Pick a start and end day to begin";

    return [...chosenSegs, prompt].join(" · ");
  }, [
    firstError,
    hasInstrument,
    instruments,
    footerPropSegment,
    hasRange,
    rangeText,
    windowFooterSeg,
    tradingDaysCount,
    anchored,
    accountType,
    selectedFirmMeta,
    selectedPreset,
  ]);

  const startingNum = Number(startingBalance) || selectedPreset?.startingBalance || 0;
  const lockLevelTarget =
    basePresetRules?.lockLevelDelta != null ? startingNum + basePresetRules.lockLevelDelta : null;

  const enterAnim = (delayIdx: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.22,
            ease: FLOW_EASE,
            delay: delayIdx * 0.04,
          },
        };

  return (
    <div className="eb-screen mx-auto w-full max-w-[40rem] pb-[calc(80px+var(--chrome-bottom,0px))] lg:max-w-[66rem] lg:pb-4">
      {/* Quiet back navigation */}
      <div className="mb-2 flex items-center">
        <button
          type="button"
          onClick={() => router.push("/backtesting")}
          aria-label="Back to Backtesting"
          className="eb-interactive eb-focus-ring inline-flex min-h-[40px] items-center gap-2 rounded-full px-3 text-[13.5px] font-medium text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill)] hover:text-[var(--eb-text-primary)]"
        >
          <ArrowLeftIcon className="h-4 w-4" strokeWidth={1.5} />
          <span>Backtesting</span>
        </button>
      </div>

      {/* Main surface */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: FLOW_EASE }}
        className="rounded-[20px] bg-[var(--eb-bg-panel)] ring-1 ring-inset ring-[var(--eb-hairline)]"
      >
        <div className="px-6 pt-5 pb-5 lg:px-8 lg:pt-6 lg:pb-6">
          {/* Header block: Replay Name + Strategy selector */}
          <motion.header
            {...enterAnim(0)}
            className="relative z-30 border-b border-[var(--eb-hairline)] pb-4 lg:pb-5"
          >
            <p className="text-[12px] font-medium text-[var(--eb-text-tertiary)]">
              New replay
            </p>

            <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
              <div className="min-w-0 flex-1">
                <label htmlFor="eb-replay-name" className="sr-only">
                  Replay name
                </label>
                <input
                  id="eb-replay-name"
                  type="text"
                  value={replayName}
                  onChange={(e) => setReplayName(e.target.value)}
                  placeholder="Untitled replay"
                  maxLength={90}
                  autoComplete="off"
                  className="eb-title-display w-full border-b border-transparent bg-transparent py-0.5 text-[24px] leading-tight text-[var(--eb-text-primary)] transition-colors duration-200 placeholder:text-[var(--eb-text-tertiary)] focus:border-[var(--eb-accent)] sm:text-[27px]"
                />
              </div>

              <div className="flex shrink-0 items-center">
                <StrategySelector value={strategyId} onChange={setStrategyId} />
              </div>
            </div>
          </motion.header>

          {/* Two columns on lg+, clean stack under 1100px */}
          <div className="mt-5 grid grid-cols-1 gap-y-6 lg:mt-6 lg:grid-cols-[minmax(0,24.5rem)_minmax(0,1fr)] lg:items-start lg:gap-x-8">
            {/* LEFT COLUMN: Calendar + slim Time window row directly below */}
            <motion.section {...enterAnim(1)} className="space-y-3">
              <RangeCalendar
                from={fromDate}
                to={toDate}
                anchored={anchored}
                min={minDate}
                max={maxDay}
                todayKey={todayKey}
                onPick={pickDay}
              />
              {errorFor("period") && (
                <p role="alert" className="text-[13px] font-medium text-loss">
                  {errorFor("period")}
                </p>
              )}

              <TimeWindowEditor value={dailyWindow} onChange={handleDailyWindowChange} />
            </motion.section>

            {/* RIGHT COLUMN: Either Real normal expanded layout, Prop guided setup, or completed Prop Rules card */}
            <motion.section {...enterAnim(2)} className="min-w-0 space-y-5">
              {accountType === "personal" ? (
                /* Real Mode: normal expanded layout (Instruments + Account + Starting balance) */
                <>
                  <div className="space-y-2.5">
                    <SectionHeading>Instruments</SectionHeading>
                    <InstrumentPicker
                      selected={instruments}
                      onChange={(next) => {
                        setErrors((e) => e.filter((x) => x.field !== "instruments"));
                        setInstruments(next);
                      }}
                    />
                    {errorFor("instruments") && (
                      <p role="alert" className="text-[13px] font-medium text-loss">
                        {errorFor("instruments")}
                      </p>
                    )}
                  </div>

                  <div className="space-y-3.5">
                    <SectionHeading>Account</SectionHeading>
                    <SegmentedControl
                      layoutId="seg-account"
                      label="Account type"
                      value={accountType}
                      onChange={(nextType) => {
                        setAccountType(nextType);
                        if (nextType === "prop") {
                          setEditingSetup(false);
                          const validInst = propFirmId
                            ? reconcileInstrumentsForFirm(propFirmId, activePropMarket)
                            : hasInstrument;
                          if (selectedFirmMeta && selectedPreset && validInst) {
                            loadRulesFromPreset(selectedPreset);
                            setStepDoneInstrument(true);
                          } else {
                            setStepDoneInstrument(validInst);
                          }
                        }
                      }}
                      options={[
                        { id: "personal", label: "Real" },
                        { id: "prop", label: "Prop" },
                      ]}
                    />

                    <div className="space-y-1.5">
                      <FieldLabel htmlFor="start-balance">Starting balance</FieldLabel>
                      <div className="eb-focus-within-ring flex h-11 items-center rounded-[12px] bg-[var(--eb-bg-fill)] px-3.5 transition-colors hover:bg-[var(--eb-bg-fill-hover)]">
                        <span className="mr-2 text-[15px] text-[var(--eb-text-tertiary)]">
                          {sym}
                        </span>
                        <input
                          id="start-balance"
                          type="number"
                          min={0}
                          step={100}
                          inputMode="decimal"
                          enterKeyHint="done"
                          value={startingBalance}
                          onChange={(e) => setStartingBalance(e.target.value)}
                          className="min-w-0 flex-1 bg-transparent text-[16px] font-medium text-[var(--eb-text-primary)] tabular-nums placeholder:text-[var(--eb-text-tertiary)]"
                        />
                      </div>
                    </div>

                    {errorFor("startingBalance") && (
                      <p role="alert" className="text-[13px] font-medium text-loss">
                        {errorFor("startingBalance")}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                /* Prop Mode: Guided collapsible steps -> Rules card ONLY */
                <div className="space-y-4">
                  {/* Guided / Editable setup steps: collapse away cleanly once complete */}
                  <AnimatePresence initial={false}>
                    {!propEndState && (
                      <Collapse key="prop-guided-steps">
                        <div className="space-y-4">
                          {/* Step 1: Account (Real / Prop) */}
                          <div className="space-y-2.5">
                            <SectionHeading>Account</SectionHeading>
                            <SegmentedControl
                              layoutId="seg-account"
                              label="Account type"
                              value={accountType}
                              onChange={(nextType) => {
                                setAccountType(nextType);
                                if (nextType === "personal") {
                                  setStartingBalance(String(settings.startingEquity || 50000));
                                  setEditingSetup(false);
                                }
                              }}
                              options={[
                                { id: "personal", label: "Real" },
                                { id: "prop", label: "Prop" },
                              ]}
                            />
                          </div>

                          {/* Step 2: Firm (drives available instruments and rules) */}
                          <div className="space-y-1.5">
                            <FieldLabel>Firm</FieldLabel>
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                setFirmPickerOpen(true);
                              }}
                              className="eb-interactive eb-focus-ring flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[12px] bg-[var(--eb-bg-fill)] px-3.5 py-2 text-left hover:bg-[var(--eb-bg-fill-hover)]"
                            >
                              {selectedFirmMeta ? (
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <FirmLogo firm={selectedFirmMeta} size="xs" />
                                  <span className="truncate text-[14px] font-medium text-[var(--eb-text-primary)]">
                                    {selectedFirmMeta.name}
                                  </span>
                                </span>
                              ) : (
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <span
                                    aria-hidden
                                    className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px] bg-[var(--eb-bg-elevated)] font-mono text-[10.5px] font-semibold text-[var(--eb-text-tertiary)]"
                                  >
                                    PF
                                  </span>
                                  <span className="text-[14px] font-medium text-[var(--eb-text-secondary)]">
                                    Choose your firm
                                  </span>
                                </span>
                              )}
                              <ChevronRightIcon
                                className="h-4 w-4 shrink-0 text-[var(--eb-text-tertiary)]"
                                strokeWidth={1.5}
                              />
                            </button>
                          </div>

                          {/* Step 3: Clean Apple-style rows for Plan and Size */}
                          <AnimatePresence initial={false}>
                            {selectedFirmMeta && (
                              <Collapse key="step-plan-size">
                                <div className="space-y-3">
                                  {backtestPlans.length > 0 && (
                                    <div className="space-y-1.5">
                                      <FieldLabel>Plan</FieldLabel>
                                      <ApplePillSelect
                                        layoutId="seg-prop-plan"
                                        label="Plan"
                                        value={activePlan?.key ?? ""}
                                        onChange={(planKey) => {
                                          setPropPlanKey(planKey);
                                          const plan = backtestPlans.find((pl) => pl.key === planKey);
                                          if (!plan) return;
                                          if (propFirmId) {
                                            reconcileInstrumentsForFirm(
                                              propFirmId,
                                              plan.presets[0]?.market ?? null,
                                            );
                                          }
                                          // Only auto-match a preset if an account size was already chosen;
                                          // otherwise wait until the user clicks a Size pill before collapsing.
                                          if (propPresetId) {
                                            const matching =
                                              plan.presets.find(
                                                (p) =>
                                                  p.startingBalance ===
                                                  selectedPreset?.startingBalance,
                                              ) ??
                                              plan.presets.find((p) => p.startingBalance === 50000) ??
                                              plan.presets[0];
                                            if (matching) {
                                              pickPreset(matching, false);
                                            }
                                          }
                                        }}
                                        options={backtestPlans.map((pl) => ({
                                          id: pl.key,
                                          label: pl.label,
                                        }))}
                                      />
                                    </div>
                                  )}

                                  {sizePresets.length > 0 && (
                                    <div className="space-y-1.5">
                                      <FieldLabel>Size</FieldLabel>
                                      <ApplePillSelect
                                        layoutId="seg-prop-size"
                                        label="Size"
                                        value={selectedPreset?.id ?? ""}
                                        onChange={(pid) => {
                                          const target = sizePresets.find((p) => p.id === pid);
                                          if (target) pickPreset(target, hasInstrument);
                                        }}
                                        options={sizePresets.map((p) => ({
                                          id: p.id,
                                          label: p.sizeLabel,
                                        }))}
                                      />
                                    </div>
                                  )}
                                </div>
                              </Collapse>
                            )}
                          </AnimatePresence>

                          {/* Step 4: Instruments (scoped to the chosen firm & plan market) */}
                          <div className="space-y-2.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <SectionHeading>Instruments</SectionHeading>
                              {firmInstrumentScope && (
                                <span className="truncate text-[12px] font-medium text-[var(--eb-text-tertiary)]">
                                  {firmInstrumentScope.summaryLabel}
                                </span>
                              )}
                            </div>

                            <AnimatePresence initial={false}>
                              {!hasInstrument || !stepDoneInstrument ? (
                                <Collapse key="step-inst">
                                  <div className="space-y-2">
                                    <InstrumentPicker
                                      selected={instruments}
                                      firmScope={firmInstrumentScope}
                                      onChange={(next) => {
                                        setErrors((e) =>
                                          e.filter((x) => x.field !== "instruments"),
                                        );
                                        setInstruments(next);
                                      }}
                                      onRowPicked={() => setStepDoneInstrument(true)}
                                    />
                                    {errorFor("instruments") && (
                                      <p role="alert" className="text-[13px] font-medium text-loss">
                                        {errorFor("instruments")}
                                      </p>
                                    )}
                                  </div>
                                </Collapse>
                              ) : (
                                <Collapse key="step-inst-summary">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      haptic.selection();
                                      setStepDoneInstrument(false);
                                    }}
                                    className="eb-interactive eb-focus-ring flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[12px] bg-[var(--eb-bg-fill)] px-3.5 py-2 text-left hover:bg-[var(--eb-bg-fill-hover)]"
                                  >
                                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                      {instruments.map((sym) => (
                                        <span
                                          key={sym}
                                          className="rounded-[7px] bg-[var(--eb-bg-elevated)] px-2 py-0.5 font-mono text-[12.5px] font-semibold text-[var(--eb-text-primary)]"
                                        >
                                          {sym}
                                        </span>
                                      ))}
                                    </span>
                                    <span className="shrink-0 text-[12.5px] font-medium text-[var(--eb-accent-text)]">
                                      Change
                                    </span>
                                  </button>
                                </Collapse>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>
                      </Collapse>
                    )}
                  </AnimatePresence>

                  {/* Step 5: Prop Rules Card (20px radius, 24px padding matching Calendar; full rules on completion, shrinks to header strip while editing) */}
                  {selectedFirmMeta && selectedPreset && basePresetRules && config.propRules && (
                    <div className="rounded-[20px] bg-[var(--eb-bg-fill)] p-6">
                      {/* Slim integrated header row inside Rules card */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <FirmLogo firm={selectedFirmMeta} size="xs" />
                          <p
                            title={propHeaderSummary}
                            className="min-w-0 text-[13.5px] font-semibold leading-snug text-[var(--eb-text-primary)] tabular-nums"
                          >
                            {propHeaderSummary}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {propEndState && anyRuleEdited && (
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                loadRulesFromPreset(selectedPreset);
                              }}
                              className="eb-interactive eb-focus-ring min-h-[36px] rounded-full px-2.5 text-[12px] font-medium text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                            >
                              Reset to firm rules
                            </button>
                          )}
                          {propEndState && (
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                setCustomizingRules((v) => !v);
                              }}
                              className="eb-interactive eb-focus-ring min-h-[36px] rounded-full px-3 text-[12.5px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)]"
                            >
                              {customizingRules ? "Done" : "Customize"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              haptic.selection();
                              if (editingSetup) {
                                setEditingSetup(false);
                                setStepDoneInstrument(true);
                              } else {
                                setCustomizingRules(false);
                                setStepDoneInstrument(false);
                                setEditingSetup(true);
                              }
                            }}
                            className="eb-interactive eb-focus-ring min-h-[36px] rounded-full px-3 text-[12.5px] font-medium text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                          >
                            {editingSetup ? "Done" : "Edit"}
                          </button>
                        </div>
                      </div>

                      {/* Collapsible 2-col Tile Body (expands cleanly only in Prop End State; shrinks away in Edit mode) */}
                      <AnimatePresence initial={false}>
                        {propEndState && (
                          <Collapse key="rules-card-body">
                            <div className="mt-4 space-y-3.5 lg:max-h-[calc(100dvh-310px)] lg:overflow-y-auto lg:pr-0.5">
                              {!customizingRules ? (
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                  <RuleTile
                                    label="Starting balance"
                                    value={formatMoney(startingNum)}
                                    edited={editedStarting}
                                  />

                                  {(profitTarget || basePresetRules.profitTarget != null) &&
                                    Number(profitTarget || basePresetRules.profitTarget) > 0 && (
                                      <RuleTile
                                        label="Profit target"
                                        value={formatMoney(
                                          Number(profitTarget || basePresetRules.profitTarget),
                                        )}
                                        edited={editedProfitTarget}
                                      />
                                    )}

                                  <RuleTile
                                    label="Max drawdown"
                                    value={formatMoney(Number(maxDrawdown) || 0)}
                                    subValue={drawdownTypeLabel({
                                      drawdownMode,
                                      trailingBasis,
                                    })}
                                    edited={editedDrawdown}
                                  />

                                  {(dailyLossLimit || basePresetRules.dailyLossLimit != null) &&
                                    Number(dailyLossLimit || basePresetRules.dailyLossLimit) > 0 && (
                                      <RuleTile
                                        label="Daily loss limit"
                                        value={formatMoney(
                                          Number(dailyLossLimit || basePresetRules.dailyLossLimit),
                                        )}
                                        subValue={
                                          basePresetRules.dailyLossMode === "hard"
                                            ? "hard · fails account"
                                            : "soft · pauses day"
                                        }
                                        edited={editedDailyLoss}
                                      />
                                    )}

                                  {(maxContracts || basePresetRules.maxContractsRaw) && (
                                    <RuleTile
                                      label="Max contracts"
                                      value={formatMaxContractsDisplay(
                                        maxContracts &&
                                          basePresetRules.maxContractsRaw &&
                                          Number(maxContracts) === basePresetRules.maxContracts
                                          ? basePresetRules.maxContractsRaw
                                          : maxContracts || basePresetRules.maxContractsRaw || "",
                                        selectedPreset?.market === "futures",
                                      )}
                                      edited={editedMaxContracts}
                                    />
                                  )}

                                  {(consistencyEnabled || basePresetRules.consistencyRule?.enabled) && (
                                    <RuleTile
                                      label="Consistency"
                                      value={consistencyEnabled ? `${consistencyPct}%` : "Off"}
                                      subValue={
                                        consistencyEnabled
                                          ? selectedPreset?.accountKind === "funded"
                                            ? "max single day · funded"
                                            : "max single day"
                                          : undefined
                                      }
                                      edited={editedConsistency}
                                    />
                                  )}

                                  {stageConsistency &&
                                    selectedPreset?.accountKind !== "funded" &&
                                    stageConsistency.funded.hasConsistency !== null && (
                                      <RuleTile
                                        label="Funded consistency"
                                        value={
                                          stageConsistency.funded.hasConsistency
                                            ? `${stageConsistency.funded.limitPct ?? ""}%`
                                            : "None"
                                        }
                                        subValue={
                                          stageConsistency.funded.hasConsistency
                                            ? "payout stage"
                                            : "no payout rule"
                                        }
                                      />
                                    )}

                                  {stageConsistency &&
                                    selectedPreset?.accountKind === "funded" &&
                                    stageConsistency.evaluation.hasConsistency !== null && (
                                      <RuleTile
                                        label="Eval consistency"
                                        value={
                                          stageConsistency.evaluation.hasConsistency
                                            ? `${stageConsistency.evaluation.limitPct ?? ""}%`
                                            : "None"
                                        }
                                        subValue={
                                          stageConsistency.evaluation.hasConsistency
                                            ? "evaluation stage"
                                            : "no eval rule"
                                        }
                                      />
                                    )}

                                  {(minTradingDays || basePresetRules.minTradingDays != null) &&
                                    Number(minTradingDays || basePresetRules.minTradingDays) > 0 && (
                                      <RuleTile
                                        label="Min trading days"
                                        value={`${minTradingDays || basePresetRules.minTradingDays} ${
                                          Number(minTradingDays || basePresetRules.minTradingDays) ===
                                          1
                                            ? "day"
                                            : "days"
                                        }`}
                                        edited={editedMinDays}
                                      />
                                    )}

                                  {lockLevelTarget != null && basePresetRules.lockLevelDelta != null && (
                                    <RuleTile
                                      label="Locks at"
                                      value={formatMoney(lockLevelTarget)}
                                      subValue={
                                        basePresetRules.lockLevelDelta === 0
                                          ? "At starting balance"
                                          : `+${formatMoney(basePresetRules.lockLevelDelta)} above start`
                                      }
                                    />
                                  )}
                                </div>
                              ) : (
                                /* Inline editable tiles in Customize mode */
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                  <EditableRuleTile
                                    id="custom-sb"
                                    label="Starting balance"
                                    value={startingBalance}
                                    onChange={setStartingBalance}
                                    edited={editedStarting}
                                  />
                                  <EditableRuleTile
                                    id="custom-pt"
                                    label="Profit target"
                                    value={profitTarget}
                                    onChange={setProfitTarget}
                                    placeholder="None"
                                    edited={editedProfitTarget}
                                  />
                                  <EditableRuleTile
                                    id="custom-dd"
                                    label="Max drawdown"
                                    value={maxDrawdown}
                                    onChange={setMaxDrawdown}
                                    edited={editedDrawdown}
                                  />
                                  <div className="rounded-[12px] bg-white/[0.04] p-3 in-[[data-theme='light']]:bg-black/[0.04]">
                                    <div className="mb-1.5 flex items-center gap-1.5">
                                      <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]">
                                        Drawdown type
                                      </span>
                                      {editedDrawdown && <EditedDot />}
                                    </div>
                                    <SegmentedControl
                                      layoutId="custom-dd-mode"
                                      label="Drawdown type"
                                      compact
                                      value={
                                        drawdownMode === "static"
                                          ? "static"
                                          : trailingBasis === "eod"
                                            ? "eod"
                                            : "live"
                                      }
                                      onChange={(val) => {
                                        const matchVariant = activePlan?.allVariants.find(
                                          (v) =>
                                            v.startingBalance ===
                                              (selectedPreset?.startingBalance ??
                                                Number(startingBalance)) &&
                                            (val === "static"
                                              ? v.drawdownMode === "static"
                                              : v.drawdownMode === "dynamic" &&
                                                (v.trailingBasis ?? "eod") === val),
                                        );
                                        if (matchVariant && matchVariant.id !== selectedPreset?.id) {
                                          pickPreset(matchVariant, false);
                                          setCustomizingRules(true);
                                          return;
                                        }
                                        if (val === "static") {
                                          setDrawdownMode("static");
                                        } else {
                                          setDrawdownMode("trailing");
                                          setTrailingBasis(val === "eod" ? "eod" : "live");
                                        }
                                      }}
                                      options={[
                                        { id: "static", label: "Static" },
                                        { id: "eod", label: "EOD" },
                                        { id: "live", label: "Trailing" },
                                      ]}
                                    />
                                  </div>
                                  <EditableRuleTile
                                    id="custom-dll"
                                    label="Daily loss limit"
                                    value={dailyLossLimit}
                                    onChange={setDailyLossLimit}
                                    placeholder="None"
                                    edited={editedDailyLoss}
                                  />
                                  <EditableRuleTile
                                    id="custom-mc"
                                    label="Max contracts"
                                    value={maxContracts}
                                    onChange={setMaxContracts}
                                    placeholder="Unlimited"
                                    edited={editedMaxContracts}
                                  />
                                  <EditableRuleTile
                                    id="custom-min-days"
                                    label="Min trading days"
                                    value={minTradingDays}
                                    onChange={setMinTradingDays}
                                    placeholder="0"
                                    edited={editedMinDays}
                                  />
                                  <div className="rounded-[12px] bg-white/[0.04] p-3 in-[[data-theme='light']]:bg-black/[0.04]">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5">
                                        <label
                                          htmlFor="custom-cons"
                                          className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]"
                                        >
                                          Consistency %
                                        </label>
                                        {editedConsistency && <EditedDot />}
                                      </div>
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={consistencyEnabled}
                                        aria-label="Toggle consistency rule"
                                        onClick={() => {
                                          haptic.selection();
                                          setConsistencyEnabled((v) => !v);
                                        }}
                                        className={cn(
                                          "eb-interactive eb-focus-ring relative h-4 w-7 rounded-full",
                                          consistencyEnabled
                                            ? "bg-[var(--eb-accent)]"
                                            : "bg-white/[0.16] in-[[data-theme='light']]:bg-black/[0.16]",
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            "absolute top-[2px] h-3 w-3 rounded-full bg-white shadow-xs transition-all duration-200",
                                            consistencyEnabled ? "left-[14px]" : "left-[2px]",
                                          )}
                                        />
                                      </button>
                                    </div>
                                    {consistencyEnabled ? (
                                      <input
                                        id="custom-cons"
                                        type="number"
                                        min={1}
                                        max={100}
                                        inputMode="numeric"
                                        value={consistencyPct}
                                        onChange={(e) => setConsistencyPct(e.target.value)}
                                        className="eb-focus-ring mt-1.5 h-8 w-full rounded-[8px] bg-white/[0.05] px-2.5 text-[15px] font-semibold text-[var(--eb-text-primary)] tabular-nums"
                                      />
                                    ) : (
                                      <p className="mt-1.5 text-[14px] font-semibold text-[var(--eb-text-tertiary)]">
                                        Off
                                      </p>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px] text-[var(--eb-text-tertiary)]">
                                <span>
                                  Rules from {selectedFirmMeta.name} · Checked {selectedFirmMeta.verifiedAt}.
                                </span>
                                <button
                                  type="button"
                                  disabled={syncingFirmRules}
                                  onClick={async () => {
                                    if (!propFirmId || syncingFirmRules) return;
                                    setSyncingFirmRules(true);
                                    try {
                                      const res = await fetchAndApplyPropRefresh({
                                        force: true,
                                        firmId: propFirmId,
                                      });
                                      if (res && selectedPreset) {
                                        const refreshed = presetById(selectedPreset.id);
                                        if (refreshed && !anyRuleEdited) {
                                          loadRulesFromPreset(refreshed);
                                        }
                                      }
                                    } finally {
                                      setSyncingFirmRules(false);
                                    }
                                  }}
                                  className="eb-focus-ring rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)] disabled:opacity-50"
                                >
                                  {syncingFirmRules ? "Syncing…" : "Sync live"}
                                </button>
                              </div>
                            </div>
                          </Collapse>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              )}

              <PropFirmPickerModal
                open={firmPickerOpen}
                onClose={() => setFirmPickerOpen(false)}
                selectedFirmId={propFirmId}
                onSelectFirm={(id) => {
                  const keepCollapse = !editingSetup;
                  handleSelectFirm(id, {
                    requireSizePick: true,
                    collapseAfter: keepCollapse,
                  });
                }}
                existingChallenges={existingChallenges}
                instrumentScope={propScope}
              />
            </motion.section>
          </div>
        </div>

        {/* Sticky bottom bar: frosted opaque-enough surface, summary built from chosen items on left, gold CTA on right */}
        <footer className="sticky bottom-[var(--chrome-bottom,0px)] z-30 rounded-b-[20px] border-t border-[var(--eb-hairline)] bg-[var(--eb-bg-panel)]/95 px-6 py-3.5 backdrop-blur-2xl lg:px-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <p
                aria-live="polite"
                title={footerPrimaryText}
                className={cn(
                  "min-w-0 truncate text-[13px] tabular-nums",
                  firstError
                    ? "font-medium text-loss"
                    : hasRange
                      ? "font-medium text-[var(--eb-text-primary)]"
                      : "font-normal text-[var(--eb-text-secondary)]",
                )}
              >
                {footerPrimaryText}
              </p>

              {(hasRange || anchored) && (
                <button
                  type="button"
                  onClick={clearDateRange}
                  className="eb-interactive eb-focus-ring shrink-0 rounded-full px-2 py-1 text-[12.5px] font-medium text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                >
                  Clear
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!canStart}
              onClick={() => void onCreate()}
              className={cn(
                "eb-interactive eb-focus-ring inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold tracking-[-0.01em]",
                canStart
                  ? "bg-[var(--eb-accent)] text-[var(--eb-on-accent)] hover:bg-[var(--eb-accent-bright)] hover:shadow-[0_0_24px_var(--eb-accent-glow)]"
                  : "cursor-not-allowed bg-[var(--eb-bg-fill)] text-[var(--eb-text-tertiary)] opacity-75",
              )}
            >
              <span>{creating ? "Starting…" : "Start replay"}</span>
            </button>
          </div>
        </footer>
      </motion.div>
    </div>
  );
}

function EditedDot() {
  return (
    <span
      aria-label="Edited"
      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--eb-accent)]"
    />
  );
}

function RuleTile({
  label,
  value,
  subValue,
  edited = false,
}: {
  label: string;
  value: string;
  subValue?: string;
  edited?: boolean;
}) {
  return (
    <div className="rounded-[12px] bg-white/[0.04] p-3.5 in-[[data-theme='light']]:bg-black/[0.04]">
      <div className="flex items-center gap-1.5">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]">
          {label}
        </span>
        {edited && <EditedDot />}
      </div>
      <p className="mt-1 break-words text-[15px] font-semibold leading-snug text-[var(--eb-text-primary)] tabular-nums">
        {value}
      </p>
      {subValue && (
        <p className="mt-0.5 break-words text-[11.5px] font-normal text-[var(--eb-text-secondary)]">
          {subValue}
        </p>
      )}
    </div>
  );
}

function EditableRuleTile({
  id,
  label,
  value,
  onChange,
  placeholder,
  edited = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  edited?: boolean;
}) {
  return (
    <div className="rounded-[12px] bg-white/[0.04] p-3 in-[[data-theme='light']]:bg-black/[0.04]">
      <div className="flex items-center gap-1.5">
        <label
          htmlFor={id}
          className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]"
        >
          {label}
        </label>
        {edited && <EditedDot />}
      </div>
      <input
        id={id}
        type="number"
        min={0}
        step={50}
        inputMode="decimal"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="eb-focus-ring mt-1 h-8 w-full rounded-[8px] bg-white/[0.05] px-2.5 text-[15px] font-semibold text-[var(--eb-text-primary)] tabular-nums placeholder:text-[var(--eb-text-tertiary)]"
      />
    </div>
  );
}

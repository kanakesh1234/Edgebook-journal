"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type {
  Challenge,
  CurrencyCode,
  DisciplineRulesConfig,
  JournalEntry,
  ManualDisciplineRule,
  NoTradeLog,
  TradePlan,
} from "@/lib/types";
import { CURRENCY_SYMBOLS } from "@/lib/types";
import {
  evaluateDisciplineProgress,
  normalizeDisciplineRules,
  type HeatmapDay,
  type RuleBreakdownRow,
} from "@/lib/discipline-rules";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn, uid } from "@/lib/utils";
import type { StatUnit } from "@/lib/stats";
import {
  CheckIcon,
  PlusIcon,
  SlidersIcon,
  TrashIcon,
  XIcon,
} from "@/components/ui/icons";
import { btn, btnPrimary, Segmented } from "@/components/lab/lab-ui";
import {
  CalendarDays,
  Flame,
  InsightHeroBadge,
  InsightHeroCard,
  InsightHeroStatBox,
  InsightIconCircle,
  InsightSectionCard,
  InsightSectionHeader,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

const WEEKDAYS_MON_FIRST: { dow: number; short: string; label: string }[] = [
  { dow: 1, short: "M", label: "Monday" },
  { dow: 2, short: "T", label: "Tuesday" },
  { dow: 3, short: "W", label: "Wednesday" },
  { dow: 4, short: "T", label: "Thursday" },
  { dow: 5, short: "F", label: "Friday" },
  { dow: 6, short: "S", label: "Saturday" },
  { dow: 0, short: "S", label: "Sunday" },
];

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

function shortRuleName(row: RuleBreakdownRow): string {
  switch (row.id) {
    case "auto.maxLossPerDayAllAccounts":
      return "Daily loss cap";
    case "auto.maxLossPerTrade":
      return "Max loss / trade";
    case "auto.tradingHours":
      return "Trading hours";
    case "auto.startMyDayCutoff":
      return "Start my day";
    case "auto.requirePlaybook":
      return "Playbook linked";
    case "auto.requireStopLoss":
      return "Stop loss set";
    default:
      return row.label.replace(/\s*\([^)]*\)\s*/g, "").trim();
  }
}

function computeRuleEdge(row: RuleBreakdownRow, unit: StatUnit): number | null {
  const followedVal = unit === "r" ? row.avgRWhenFollowed : row.avgPnlWhenFollowed;
  const brokenVal = unit === "r" ? row.avgRWhenBroken : row.avgPnlWhenBroken;
  if (followedVal !== null && brokenVal !== null) return followedVal - brokenVal;
  if (brokenVal !== null) return -brokenVal;
  return null;
}

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return `${SHORT_MONTHS[m - 1] ?? ""} ${d}, ${y}`;
}

/* ------------------------------------------------------------------ */
/*  Gold Toggle Switch (Apple-native, Gold & White only)               */
/* ------------------------------------------------------------------ */

function GoldSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-[24px] w-[42px] shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-gold-strong/50",
        checked
          ? "border-gold-strong bg-gold-strong"
          : "border-line bg-ink/[0.08] in-[[data-theme='light']]:bg-black/[0.08]",
      )}
    >
      <span
        className={cn(
          "pointer-events-none block h-[18px] w-[18px] rounded-full bg-raised shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
          checked ? "translate-x-[20px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Insights-Matched Rule Icons & Tones                                */
/*  gold money · violet checklist · blue clock · teal sunrise          */
/* ------------------------------------------------------------------ */

function ruleIconTone(ruleId: string, kind: "auto" | "manual"): InsightTone {
  if (ruleId === "auto.maxLossPerDayAllAccounts" || ruleId === "auto.maxLossPerTrade") {
    return "gold";
  }
  if (ruleId === "auto.tradingHours") return "blue";
  if (ruleId === "auto.startMyDayCutoff") return "teal";
  if (kind === "manual" || ruleId === "auto.requirePlaybook" || ruleId === "auto.requireStopLoss") {
    return "violet";
  }
  return "gold";
}

function RuleIcon({
  ruleId,
  kind,
  className,
}: {
  ruleId: string;
  kind: "auto" | "manual";
  className?: string;
}) {
  if (ruleId === "auto.tradingHours") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v4.5l3 2" />
      </svg>
    );
  }
  if (ruleId === "auto.startMyDayCutoff") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M12 4v3M5.6 7.6l2.1 2.1M18.4 7.6l-2.1 2.1M4 16h16M7 16a5 5 0 0 1 10 0" />
      </svg>
    );
  }
  if (ruleId === "auto.maxLossPerTrade" || ruleId === "auto.maxLossPerDayAllAccounts") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M12 3v18M16.5 7.5a3.5 3.5 0 0 0-3.5-2h-2a3 3 0 0 0 0 6h2a3 3 0 0 1 0 6h-2.5a3.5 3.5 0 0 1-3.5-2" />
      </svg>
    );
  }
  if (ruleId === "auto.requirePlaybook") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H12v16H6.5A2.5 2.5 0 0 1 4 17.5v-11Z" />
        <path d="M20 6.5A2.5 2.5 0 0 0 17.5 4H12v16h5.5a2.5 2.5 0 0 0 2.5-2.5v-11Z" />
      </svg>
    );
  }
  if (ruleId === "auto.requireStopLoss") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9 4-.9 7-4.4 7-9V6l-7-3Z" />
        <path d="m9.2 12.2 2 2 3.8-4" />
      </svg>
    );
  }
  if (kind === "manual") {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <path d="m4 7 2 2 3.5-3.5M13 7h7M4 15l2 2 3.5-3.5M13 15h7" />
      </svg>
    );
  }
  return <CheckIcon className={className} />;
}

/* ------------------------------------------------------------------ */
/*  Full-Year Gold Calendar Heatmap (1 Jan – 31 Dec)                   */
/* ------------------------------------------------------------------ */

function compactRuleCondition(row: RuleBreakdownRow): string {
  if (row.id === "auto.maxLossPerTrade" || row.id === "auto.maxLossPerDayAllAccounts") {
    const cleaned = row.condition
      .replace(/^≤\s*/, "")
      .replace(/\s*\/\s*(trade|day)$/i, "")
      .trim();
    return `Limit ${cleaned}`;
  }
  if (row.kind === "manual") return "Manual";
  return row.condition;
}

function heatmapCellClass(day: HeatmapDay): string {
  if (day.isFuture) {
    return "border border-dashed border-line-soft/75 bg-transparent opacity-45";
  }
  if (day.rulesTotal === 0) {
    return "border border-line-soft bg-transparent";
  }
  if (day.level === 4) return "border border-gold-strong bg-gold-strong";
  if (day.level === 3) return "border border-gold/55 bg-gold/[0.68]";
  if (day.level === 2) return "border border-gold/40 bg-gold/[0.42]";
  if (day.level === 1) return "border border-gold/25 bg-gold/[0.20]";
  return "border border-line bg-ink/[0.08] in-[[data-theme='light']]:bg-black/[0.08]";
}

interface CalendarGridData {
  weeks: (HeatmapDay | null)[][];
  monthLabels: (string | null)[];
}

function buildCalendarGrid(days: HeatmapDay[]): CalendarGridData {
  if (days.length === 0) return { weeks: [], monthLabels: [] };
  const firstMonIdx = (days[0]!.weekday + 6) % 7; // 0=Mon .. 6=Sun
  const padded: (HeatmapDay | null)[] = [];
  for (let i = 0; i < firstMonIdx; i++) padded.push(null);
  for (const d of days) padded.push(d);
  while (padded.length % 7 !== 0) padded.push(null);

  const weeks: (HeatmapDay | null)[][] = [];
  for (let i = 0; i < padded.length; i += 7) {
    weeks.push(padded.slice(i, i + 7));
  }

  const monthLabels: (string | null)[] = weeks.map((col, wi) => {
    const firstOfMonth = col.find((d) => d && d.date.endsWith("-01"));
    if (firstOfMonth) {
      const m = Number(firstOfMonth.date.slice(5, 7));
      return SHORT_MONTHS[m - 1] ?? null;
    }
    if (wi === 0) {
      const firstReal = col.find((d) => d !== null);
      if (firstReal) {
        const m = Number(firstReal.date.slice(5, 7));
        return SHORT_MONTHS[m - 1] ?? null;
      }
    }
    return null;
  });

  return { weeks, monthLabels };
}

function CalendarGridBand({
  grid,
  selectedDate,
  onHover,
  onSelect,
  gapClass,
  cellRadiusClass,
}: {
  grid: CalendarGridData;
  selectedDate: string | null;
  onHover: (day: HeatmapDay | null) => void;
  onSelect: (date: string) => void;
  gapClass: string;
  cellRadiusClass: string;
}) {
  const colCount = grid.weeks.length;
  if (colCount === 0) return null;

  return (
    <div
      className="w-full"
      onMouseLeave={() => onHover(null)}
    >
      {/* Month labels aligned to exact week columns */}
      <div className="mb-1 flex items-center gap-2">
        <div className="w-6 shrink-0" aria-hidden="true" />
        <div
          className={cn("grid flex-1", gapClass)}
          style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
        >
          {grid.monthLabels.map((lbl, wi) => (
            <div
              key={wi}
              className="min-w-0 overflow-visible whitespace-nowrap text-[10px] font-medium text-faint"
            >
              {lbl ?? ""}
            </div>
          ))}
        </div>
      </div>

      {/* 7 weekday rows (Mon..Sun) */}
      <div className="flex items-stretch gap-2">
        <div className="grid w-6 shrink-0 grid-rows-7 text-[9.5px] font-medium leading-none text-faint">
          <span className="flex items-center">Mon</span>
          <span />
          <span className="flex items-center">Wed</span>
          <span />
          <span className="flex items-center">Fri</span>
          <span />
          <span />
        </div>

        <div
          className={cn("grid flex-1", gapClass)}
          style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
        >
          {grid.weeks.map((col, wi) => (
            <div key={wi} className={cn("grid grid-rows-7", gapClass)}>
              {col.map((day, di) => {
                if (!day) {
                  return <span key={`empty-${wi}-${di}`} className="aspect-square w-full" aria-hidden="true" />;
                }
                const isSelected = selectedDate === day.date;
                return (
                  <button
                    key={day.date}
                    type="button"
                    disabled={day.isFuture}
                    onMouseEnter={() => onHover(day)}
                    onFocus={() => onHover(day)}
                    onBlur={() => onHover(null)}
                    onClick={() => onSelect(day.date)}
                    aria-label={`${formatDayLabel(day.date)}: ${
                      day.isFuture
                        ? "future day"
                        : day.rulesTotal > 0
                          ? `${day.rulesFollowed} of ${day.rulesTotal} rules followed`
                          : "no data"
                    }`}
                    className={cn(
                      "disc-cal-cell relative aspect-square w-full outline-none",
                      cellRadiusClass,
                      heatmapCellClass(day),
                      !day.isFuture && "cursor-pointer",
                      day.isToday && !isSelected && "ring-[1.5px] ring-gold-strong ring-offset-1 ring-offset-surface",
                      isSelected && "ring-2 ring-gold-strong ring-offset-1 ring-offset-surface",
                    )}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DisciplineCalendarHeatmap({
  days,
  year,
  minYear,
  maxYear,
  onSelectYear,
  evaluatedDaysCount,
  currentStreak,
  currency,
  unit,
}: {
  days: HeatmapDay[];
  year: number;
  minYear: number;
  maxYear: number;
  onSelectYear: (nextYear: number) => void;
  evaluatedDaysCount: number;
  currentStreak: number;
  currency: CurrencyCode;
  unit: StatUnit;
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);

  useEffect(() => {
    setSelectedDate(null);
    setHoveredDay(null);
  }, [year]);

  const fullGrid = useMemo(() => buildCalendarGrid(days), [days]);
  const firstHalfGrid = useMemo(
    () => buildCalendarGrid(days.filter((d) => Number(d.date.slice(5, 7)) <= 6)),
    [days],
  );
  const secondHalfGrid = useMemo(
    () => buildCalendarGrid(days.filter((d) => Number(d.date.slice(5, 7)) >= 7)),
    [days],
  );

  const selectedDay = useMemo(
    () => (selectedDate ? days.find((d) => d.date === selectedDate) ?? null : null),
    [days, selectedDate],
  );

  const activeLineDay = hoveredDay ?? selectedDay;

  const formatDayPnl = (day: HeatmapDay) => {
    if (unit === "r") {
      return day.dayR !== null ? fmtR(day.dayR) : null;
    }
    if (day.dayPnl === null) return null;
    if (day.dayPnl === 0) return formatMoney(0, currency);
    return formatSignedMoney(day.dayPnl, currency, { compact: Math.abs(day.dayPnl) >= 10000 });
  };

  const dayPnlTone = (day: HeatmapDay) => {
    const val = unit === "r" ? day.dayR : day.dayPnl;
    if (val === null || val === 0) return "text-muted";
    return val > 0 ? "text-profit" : "text-loss";
  };

  const handleSelectDate = (date: string) => {
    setSelectedDate((cur) => (cur === date ? null : date));
  };

  return (
    <InsightSectionCard>
      <InsightSectionHeader
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        iconTone="gold"
        title="Daily discipline"
        right={
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <span>
              {evaluatedDaysCount} {evaluatedDaysCount === 1 ? "day" : "days"} · {currentStreak}d streak
            </span>
            <div
              className="inline-flex items-center gap-0.5 rounded-full border border-line bg-[var(--inset-bg)] px-1 py-0.5"
              role="group"
              aria-label="Select discipline year"
            >
              <button
                type="button"
                disabled={year <= minYear}
                onClick={() => onSelectYear(year - 1)}
                aria-label="Previous year"
                className="grid h-5 w-5 place-items-center rounded-full text-muted transition-colors hover:text-ink disabled:opacity-35"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <span className="min-w-[38px] text-center text-[11.5px] font-semibold text-ink tabular-nums">
                {year}
              </span>
              <button
                type="button"
                disabled={year >= maxYear}
                onClick={() => onSelectYear(year + 1)}
                aria-label="Next year"
                className="grid h-5 w-5 place-items-center rounded-full text-muted transition-colors hover:text-ink disabled:opacity-35"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </div>
          </div>
        }
      />

      {/* Desktop: Full Year 1 Jan – 31 Dec filling full card width */}
      <div className="hidden sm:block">
        <CalendarGridBand
          grid={fullGrid}
          selectedDate={selectedDate}
          onHover={setHoveredDay}
          onSelect={handleSelectDate}
          gapClass="gap-[3px] lg:gap-[4px]"
          cellRadiusClass="rounded-[3px]"
        />
      </div>

      {/* Phone portrait: Two stacked halves (Jan–Jun and Jul–Dec), zero sideways scroll */}
      <div className="space-y-3.5 sm:hidden">
        <CalendarGridBand
          grid={firstHalfGrid}
          selectedDate={selectedDate}
          onHover={setHoveredDay}
          onSelect={handleSelectDate}
          gapClass="gap-[2px]"
          cellRadiusClass="rounded-[2px]"
        />
        <CalendarGridBand
          grid={secondHalfGrid}
          selectedDate={selectedDate}
          onHover={setHoveredDay}
          onSelect={handleSelectDate}
          gapClass="gap-[2px]"
          cellRadiusClass="rounded-[2px]"
        />
      </div>

      {/* Fixed single status line below calendar (zero floating popups, zero height shift) */}
      <div className="mt-3 flex min-h-[24px] flex-wrap items-center justify-between gap-2 border-t border-line-soft/70 pt-2.5">
        <div className="num flex min-w-0 items-center gap-2 text-[11.5px]">
          {activeLineDay ? (
            <>
              <span className="font-semibold text-ink">
                {formatDayLabel(activeLineDay.date)}
              </span>
              <span className="text-faint">·</span>
              <span className="text-muted">
                {activeLineDay.rulesTotal > 0
                  ? `${activeLineDay.rulesFollowed}/${activeLineDay.rulesTotal} rules`
                  : activeLineDay.scheduled
                    ? "No data"
                    : "Off day"}
              </span>
              {formatDayPnl(activeLineDay) !== null && (
                <>
                  <span className="text-faint">·</span>
                  <span className={cn("font-semibold", dayPnlTone(activeLineDay))}>
                    {formatDayPnl(activeLineDay)}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-faint">
              Hover a day for summary · Click to inspect rules
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-faint">
          <span>Less</span>
          <span className="h-2.5 w-2.5 rounded-[2.5px] border border-line-soft bg-transparent" />
          <span className="h-2.5 w-2.5 rounded-[2.5px] border border-gold/25 bg-gold/[0.20]" />
          <span className="h-2.5 w-2.5 rounded-[2.5px] border border-gold/40 bg-gold/[0.42]" />
          <span className="h-2.5 w-2.5 rounded-[2.5px] border border-gold/55 bg-gold/[0.68]" />
          <span className="h-2.5 w-2.5 rounded-[2.5px] border border-gold-strong bg-gold-strong" />
          <span>More</span>
        </div>
      </div>

      {/* Click-to-inspect day rules breakdown */}
      <AnimatePresence initial={false}>
        {selectedDay && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16, ease: IOS_EASE }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 text-[12px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-semibold text-ink">
                  {formatDayLabel(selectedDay.date)}
                </span>
                <span className="num text-muted">
                  {selectedDay.rulesTotal > 0
                    ? `${selectedDay.rulesFollowed}/${selectedDay.rulesTotal} rules followed`
                    : selectedDay.scheduled
                      ? "No trades or checks logged"
                      : "Unscheduled day"}
                </span>
                {formatDayPnl(selectedDay) !== null && (
                  <span className={cn("num font-semibold", dayPnlTone(selectedDay))}>
                    {formatDayPnl(selectedDay)}
                  </span>
                )}
                {selectedDay.brokenLabels.length > 0 && (
                  <span className="text-gold">
                    Broken: {selectedDay.brokenLabels.join(", ")}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                aria-label="Clear selected day"
                className="text-faint transition-colors hover:text-ink"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </InsightSectionCard>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Component: Insights-Styled Discipline Hero + Heatmap + Tiles  */
/* ------------------------------------------------------------------ */

export interface DisciplineRulesTrackerProps {
  entries: JournalEntry[];
  allEntries: JournalEntry[];
  challenges: Challenge[];
  startingEquity: number;
  currency: CurrencyCode;
  unit: StatUnit;
  plans: TradePlan[];
  dailyPlans: Record<string, TradePlan>;
  dayLogs: NoTradeLog[];
  rules?: Partial<DisciplineRulesConfig> | null;
  selectedYear?: number;
  onSelectYear?: (year: number) => void;
  onSaveRules: (rules: DisciplineRulesConfig) => void | Promise<void>;
  onToggleManualRule: (date: string, ruleId: string) => void | Promise<void>;
}

export function DisciplineRulesTracker({
  entries,
  allEntries,
  challenges,
  startingEquity,
  currency,
  unit,
  plans,
  dailyPlans,
  dayLogs,
  rules: rawRules,
  selectedYear: controlledYear,
  onSelectYear,
  onSaveRules,
}: DisciplineRulesTrackerProps) {
  const reduce = useReducedMotion();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [touchOpenId, setTouchOpenId] = useState<string | null>(null);
  const [internalYear, setInternalYear] = useState<number>(() => new Date().getFullYear());
  const containerRef = useRef<HTMLDivElement>(null);

  const activeYear = controlledYear ?? internalYear;
  const handleSelectYear = onSelectYear ?? setInternalYear;

  // Close touch-opened tile/pill when tapping outside or pressing Escape
  useEffect(() => {
    if (!touchOpenId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-disc-reveal-id]")?.getAttribute("data-disc-reveal-id") === touchOpenId) {
        return;
      }
      setTouchOpenId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTouchOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [touchOpenId]);

  const progress = useMemo(
    () =>
      evaluateDisciplineProgress({
        entries,
        allEntries,
        challenges,
        startingEquity,
        currency,
        rules: rawRules,
        plans,
        dailyPlans,
        dayLogs,
        heatmapYear: activeYear,
      }),
    [entries, allEntries, challenges, startingEquity, currency, rawRules, plans, dailyPlans, dayLogs, activeYear],
  );

  const todayYear = Number(progress.today.slice(0, 4)) || activeYear;
  const minYear = Math.min(todayYear - 2, ...(progress.availableYears.length ? progress.availableYears : [todayYear]));
  const maxYear = Math.max(todayYear, ...(progress.availableYears.length ? progress.availableYears : [todayYear]));

  const formatMetric = (val: number | null) => {
    if (val === null) return "—";
    if (unit === "r") return fmtR(val);
    if (val === 0) return formatMoney(0, currency);
    return formatSignedMoney(val, currency, { compact: Math.abs(val) >= 1000 });
  };

  const moneyTone = (val: number | null) => {
    if (val === null) return "text-faint";
    if (val > 0) return "text-profit";
    if (val < 0) return "text-loss";
    return "text-muted";
  };

  const { activeRules, alwaysFollowed, costliestRule, effectiveOverallPct } = useMemo(() => {
    const perfect: RuleBreakdownRow[] = [];
    const active: RuleBreakdownRow[] = [];

    for (const r of progress.ruleBreakdown) {
      if (r.followRatePct === 100 && r.evaluatedDays > 0) {
        perfect.push(r);
      } else {
        active.push(r);
      }
    }

    // Order costliest first (highest Edge of following)
    active.sort((a, b) => {
      const edgeA = computeRuleEdge(a, unit);
      const edgeB = computeRuleEdge(b, unit);
      if (edgeA !== null && edgeB !== null && edgeA !== edgeB) return edgeB - edgeA;
      if (edgeA !== null && edgeB === null) return -1;
      if (edgeA === null && edgeB !== null) return 1;
      const brokenA = a.evaluatedDays - a.followedDays;
      const brokenB = b.evaluatedDays - b.followedDays;
      if (brokenA !== brokenB) return brokenB - brokenA;
      if (a.followRatePct !== null && b.followRatePct !== null && a.followRatePct !== b.followRatePct) {
        return a.followRatePct - b.followRatePct;
      }
      return a.label.localeCompare(b.label);
    });

    const brokenCandidates = active
      .map((row) => ({
        row,
        edge: computeRuleEdge(row, unit),
        brokenDays: Math.max(0, row.evaluatedDays - row.followedDays),
      }))
      .filter((x) => x.brokenDays > 0);
    brokenCandidates.sort((a, b) => (b.edge ?? -Infinity) - (a.edge ?? -Infinity));
    const costliest = brokenCandidates[0] ?? null;

    let overall = progress.overallFollowRatePct;
    if (overall === null) {
      const evalRows = progress.ruleBreakdown.filter((r) => r.followRatePct !== null);
      if (evalRows.length > 0) {
        overall = Math.round(
          evalRows.reduce((s, r) => s + (r.followRatePct ?? 0), 0) / evalRows.length,
        );
      }
    }

    return {
      activeRules: active,
      alwaysFollowed: perfect,
      costliestRule: costliest,
      effectiveOverallPct: overall,
    };
  }, [progress.ruleBreakdown, progress.overallFollowRatePct, unit]);

  const heroTitle = costliestRule
    ? shortRuleName(costliestRule.row)
    : progress.ruleBreakdown.length === 0
      ? "Set your trading rules"
      : alwaysFollowed.length > 0 && activeRules.length === 0
        ? "All rules followed"
        : "No leaks logged yet";

  const heroBadgeLabel = costliestRule ? "BIGGEST LEAK" : "DISCIPLINE";
  const heroBadgeMeta =
    effectiveOverallPct !== null ? `${effectiveOverallPct}% overall` : undefined;

  const heroFollowRate = costliestRule
    ? costliestRule.row.followRatePct !== null
      ? `${costliestRule.row.followRatePct}%`
      : "—"
    : effectiveOverallPct !== null
      ? `${effectiveOverallPct}%`
      : "—";

  const heroBestStreak = costliestRule
    ? `${costliestRule.row.bestStreak}d`
    : `${progress.journalStreak.best}d`;

  const heroEdgeVal = costliestRule ? costliestRule.edge : null;
  const heroEdgeTone: "neutral" | "good" | "bad" =
    heroEdgeVal === null ? "neutral" : heroEdgeVal > 0 ? "good" : heroEdgeVal < 0 ? "bad" : "neutral";

  const tileGridCols =
    activeRules.length === 1
      ? "grid-cols-1"
      : activeRules.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : activeRules.length === 3 || activeRules.length === 6
          ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
          : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

  const handleTouchToggle = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
      setTouchOpenId((cur) => (cur === id ? null : id));
    }
  };

  return (
    <div ref={containerRef} className="space-y-5">
      {/* 1. HERO (matches Insights "Best Fit" card) */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: IOS_EASE }}
      >
        <InsightHeroCard>
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <InsightHeroBadge
                  icon={<Flame className="h-3.5 w-3.5 text-[var(--tone-amber)]" />}
                  label={heroBadgeLabel}
                  meta={heroBadgeMeta}
                />
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className={cn(
                    btn,
                    "h-7 rounded-full px-3 text-[11.5px] font-medium",
                  )}
                >
                  <SlidersIcon className="h-3 w-3 text-gold" />
                  Edit rules
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
                  {heroTitle}
                </h2>
                {costliestRule && (
                  <span className="text-[13.5px] font-medium text-muted">
                    {costliestRule.row.condition} · {costliestRule.brokenDays}{" "}
                    {costliestRule.brokenDays === 1 ? "break" : "breaks"}
                  </span>
                )}
              </div>
            </div>

            {/* Three Insights-style Stat Boxes: Follow rate · Best streak · Edge of following */}
            <div className="grid w-full shrink-0 grid-cols-3 gap-2 sm:w-auto sm:gap-2.5">
              <InsightHeroStatBox
                label="Follow rate"
                value={heroFollowRate}
                highlight
                valueTone="gold"
                className="px-2.5 py-2 sm:px-3.5 sm:py-2.5"
              />
              <InsightHeroStatBox
                label="Best streak"
                value={heroBestStreak}
                valueTone="neutral"
                className="px-2.5 py-2 sm:px-3.5 sm:py-2.5"
              />
              <InsightHeroStatBox
                label="Edge of following"
                value={formatMetric(heroEdgeVal)}
                valueTone={heroEdgeTone}
                className="px-2.5 py-2 sm:px-3.5 sm:py-2.5"
              />
            </div>
          </div>
        </InsightHeroCard>
      </motion.div>

      {/* 2. FULL-YEAR GOLD CALENDAR HEATMAP (1 Jan – 31 Dec) */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: reduce ? 0 : 0.05, ease: IOS_EASE }}
      >
        <DisciplineCalendarHeatmap
          days={progress.dailyHeatmap}
          year={activeYear}
          minYear={minYear}
          maxYear={maxYear}
          onSelectYear={handleSelectYear}
          evaluatedDaysCount={progress.evaluatedDaysCount}
          currentStreak={progress.journalStreak.current}
          currency={currency}
          unit={unit}
        />
      </motion.div>

      {/* 3. RULE TILES (Fixed height, hover/focus/tap reveals 3-line details in middle space) */}
      {progress.ruleBreakdown.length === 0 ? (
        <InsightSectionCard className="py-10 text-center">
          <p className="text-[13.5px] text-muted">
            No active rules configured. Click Edit rules to enable automated or manual checks.
          </p>
        </InsightSectionCard>
      ) : (
        <>
          {activeRules.length > 0 && (
            <div className={cn("grid gap-3", tileGridCols)}>
              {activeRules.map((row, idx) => {
                const edge = computeRuleEdge(row, unit);
                const followedVal = unit === "r" ? row.avgRWhenFollowed : row.avgPnlWhenFollowed;
                const brokenVal = unit === "r" ? row.avgRWhenBroken : row.avgPnlWhenBroken;
                const brokenDays = Math.max(0, row.evaluatedDays - row.followedDays);
                const tone = ruleIconTone(row.id, row.kind);
                const baseDelay = reduce ? 0 : 0.08 + idx * 0.045;
                const revealId = `rule:${row.id}`;
                const isTouchOpen = touchOpenId === revealId;

                return (
                  <motion.div
                    key={row.id}
                    tabIndex={0}
                    role="group"
                    aria-label={shortRuleName(row)}
                    data-disc-reveal-id={revealId}
                    data-open={isTouchOpen ? "true" : undefined}
                    onClick={() => handleTouchToggle(revealId)}
                    initial={reduce ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, delay: baseDelay, ease: IOS_EASE }}
                    className="disc-reveal flex cursor-default flex-col justify-between rounded-[20px] border border-line bg-[var(--card-bg)] p-4 text-left shadow-[var(--shadow-rest)] backdrop-blur-xl outline-none"
                  >
                    <div>
                      {/* Top row: small-caps label + tinted icon circle top right */}
                      <div className="flex items-start justify-between gap-2">
                        <span className="disc-caps pt-0.5 text-[10.5px] font-medium text-faint">
                          {shortRuleName(row)}
                        </span>
                        <InsightIconCircle tone={tone}>
                          <RuleIcon ruleId={row.id} kind={row.kind} className="h-3.5 w-3.5" />
                        </InsightIconCircle>
                      </div>

                      {/* Big number: Follow rate (neutral ink, never green/red) */}
                      <p className="mt-2.5 text-[24px] font-semibold tracking-tight text-ink tabular-nums">
                        {row.followRatePct !== null ? `${row.followRatePct}%` : "—"}
                      </p>

                      {/* Quiet line: Edge of following (green/red ONLY on money value) */}
                      <p className="mt-0.5 text-[12px] text-muted tabular-nums">
                        {edge !== null ? (
                          <>
                            <span className={cn("font-semibold", moneyTone(edge))}>
                              {formatMetric(edge)}
                            </span>
                            <span> /day edge</span>
                          </>
                        ) : (
                          <span>{row.condition}</span>
                        )}
                      </p>
                    </div>

                    {/* Reserved fixed-height middle space: 3 simplified lines fade in on hover/focus/tap */}
                    <div className="disc-reveal-body num mt-3 space-y-0.5 text-[11.5px] leading-[1.45] text-muted">
                      <p className="truncate">
                        {compactRuleCondition(row)}
                        <span className="text-faint"> · </span>
                        <span className="text-gold">{row.currentStreak}d streak</span>
                      </p>
                      <p className="truncate">
                        Kept{" "}
                        <strong className={cn("font-semibold", moneyTone(followedVal))}>
                          {formatMetric(followedVal)}
                        </strong>
                        <span className="text-faint"> · </span>
                        <span>{row.followedDays}d</span>
                      </p>
                      <p className="truncate">
                        Broken{" "}
                        <strong className={cn("font-semibold", moneyTone(brokenVal))}>
                          {formatMetric(brokenVal)}
                        </strong>
                        <span className="text-faint"> · </span>
                        <span>{brokenDays}d</span>
                      </p>
                    </div>

                    {/* Last 14 days tiny squares in calendar gold shades */}
                    <div className="mt-3">
                      <div
                        className="grid grid-cols-14 gap-[4px]"
                        aria-label={`Last 14 days for ${shortRuleName(row)}`}
                      >
                        {row.recentDays.map((d, dIdx) => (
                          <motion.span
                            key={d.date}
                            initial={reduce ? false : { opacity: 0, scale: 0.55 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                              duration: reduce ? 0 : 0.18,
                              delay: reduce ? 0 : baseDelay + 0.08 + dIdx * 0.022,
                              ease: IOS_EASE,
                            }}
                            className={cn(
                              "aspect-square w-full rounded-[3px]",
                              d.status === "followed"
                                ? "border border-gold-strong bg-gold-strong"
                                : d.status === "broken"
                                  ? "border border-gold/25 bg-gold/[0.20]"
                                  : "border border-line-soft bg-transparent",
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* 4. 100% RULES: Slim "Always followed" strip with same-line hover detail slide-in */}
          {alwaysFollowed.length > 0 && (
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: reduce ? 0 : 0.16, ease: IOS_EASE }}
              className="flex flex-wrap items-center gap-2 rounded-[18px] border border-line bg-[var(--card-bg)] px-4 py-3 shadow-[var(--shadow-rest)] backdrop-blur-xl"
            >
              <span className="disc-caps mr-1 text-[10.5px] font-medium text-faint">
                Always followed
              </span>
              {alwaysFollowed.map((r) => {
                const pillId = `pill:${r.id}`;
                const isTouchOpen = touchOpenId === pillId;
                return (
                  <div
                    key={r.id}
                    tabIndex={0}
                    role="group"
                    aria-label={`${shortRuleName(r)}: 100% over ${r.followedDays} days`}
                    data-disc-reveal-id={pillId}
                    data-open={isTouchOpen ? "true" : undefined}
                    onClick={() => handleTouchToggle(pillId)}
                    className="disc-reveal inline-flex cursor-default items-center rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-3 py-1 text-[12px] font-medium text-[var(--tone-amber)] outline-none dark:border-gold/25 dark:bg-gold/[0.09] dark:text-gold"
                  >
                    <CheckIcon className="mr-1.5 h-3 w-3 shrink-0" strokeWidth={2.5} />
                    <span className="whitespace-nowrap">{shortRuleName(r)}</span>
                    <span className="disc-inline-reveal">
                      <span className="num pl-1.5 text-[11px] font-normal text-muted">
                        · 100% · {r.followedDays}d
                      </span>
                    </span>
                  </div>
                );
              })}
            </motion.div>
          )}
        </>
      )}

      {/* Edit Rules Sheet (self-contained Apple drawer) */}
      <EditRulesSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        rules={progress.rules}
        currency={currency}
        focusManualOnOpen={false}
        onSave={async (next) => {
          await onSaveRules(next);
          setSheetOpen(false);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Edit Rules Sheet (self-contained Apple drawer)                     */
/* ------------------------------------------------------------------ */

const inputPill =
  "num h-9 rounded-full border border-line bg-raised px-3.5 text-[13px] text-ink outline-none transition-[border-color,box-shadow] focus:border-gold/60 focus:ring-4 focus:ring-gold/10";

function EditRulesSheet({
  open,
  onClose,
  rules,
  currency,
  focusManualOnOpen,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  rules: DisciplineRulesConfig;
  currency: CurrencyCode;
  focusManualOnOpen: boolean;
  onSave: (next: DisciplineRulesConfig) => void | Promise<void>;
}) {
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState<DisciplineRulesConfig>(() => normalizeDisciplineRules(rules));
  const [newRuleText, setNewRuleText] = useState("");
  const [saving, setSaving] = useState(false);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const sym = CURRENCY_SYMBOLS[currency] ?? "$";

  useEffect(() => {
    if (!open) return;
    setDraft(normalizeDisciplineRules(rules));
    setNewRuleText("");
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    let focusTimer: number | null = null;
    if (focusManualOnOpen) {
      focusTimer = window.setTimeout(() => manualInputRef.current?.focus(), 160);
    }
    return () => {
      document.documentElement.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
    };
  }, [open, rules, focusManualOnOpen, onClose]);

  const toggleDay = (dow: number) => {
    setDraft((prev) => {
      const exists = prev.tradingDays.includes(dow);
      const nextDays = exists
        ? prev.tradingDays.filter((d) => d !== dow)
        : [...prev.tradingDays, dow].sort((a, b) => a - b);
      return { ...prev, tradingDays: nextDays };
    });
  };

  const addManualRule = () => {
    const clean = newRuleText.trim();
    if (!clean) return;
    const item: ManualDisciplineRule = {
      id: uid("mr"),
      label: clean,
      days: draft.tradingDays.length > 0 ? [...draft.tradingDays] : [1, 2, 3, 4, 5],
      enabled: true,
    };
    setDraft((prev) => ({ ...prev, manualRules: [...prev.manualRules, item] }));
    setNewRuleText("");
  };

  const removeManualRule = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      manualRules: prev.manualRules.filter((r) => r.id !== id),
    }));
  };

  const toggleManualEnabled = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      manualRules: prev.manualRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      let finalDraft = draft;
      const pending = newRuleText.trim();
      if (pending) {
        finalDraft = {
          ...draft,
          manualRules: [
            ...draft.manualRules,
            {
              id: uid("mr"),
              label: pending,
              days: draft.tradingDays.length > 0 ? [...draft.tradingDays] : [1, 2, 3, 4, 5],
              enabled: true,
            },
          ],
        };
      }
      await onSave(finalDraft);
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[120] flex items-end justify-end sm:items-stretch">
          {/* Backdrop */}
          <motion.div
            key="rules-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-black/50 backdrop-blur-[3px] in-[[data-theme='light']]:bg-black/25"
          />

          {/* Slide-over Apple Sheet */}
          <motion.div
            key="rules-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Edit trading rules"
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 36 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 36 }}
            transition={reduce ? { duration: 0 } : { duration: 0.26, ease: IOS_EASE }}
            className="relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-[26px] border border-line bg-overlay/95 shadow-lift backdrop-blur-2xl sm:m-3 sm:max-h-none sm:w-[min(520px,calc(100vw-24px))] sm:rounded-[26px]"
          >
            {/* Top bar */}
            <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                  Rules &amp; Discipline
                </p>
                <h2 className="mt-0.5 text-[19px] font-semibold tracking-[-0.02em] text-ink">
                  Trading rules
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="grid h-9 w-9 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.07] hover:text-ink"
              >
                <XIcon className="h-[18px] w-[18px]" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
              {/* Trading Days */}
              <section className="space-y-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                  Trading days
                </p>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Scheduled trading days">
                  {WEEKDAYS_MON_FIRST.map((d) => {
                    const active = draft.tradingDays.includes(d.dow);
                    return (
                      <button
                        key={d.dow}
                        type="button"
                        aria-pressed={active}
                        aria-label={d.label}
                        onClick={() => toggleDay(d.dow)}
                        className={cn(
                          "grid h-9 w-9 place-items-center rounded-full border text-[13px] font-semibold transition-colors duration-150",
                          active
                            ? "border-gold-strong bg-gold-strong text-on-gold"
                            : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
                        )}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Automated Rules */}
              <section className="space-y-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                  Automated checks
                </p>

                <div className="divide-y divide-line-soft overflow-hidden rounded-[16px] border border-line bg-surface">
                  {/* Trading hours */}
                  <div className="space-y-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[14px] font-medium text-ink">Trading hours</p>
                        <p className="text-[12px] text-faint">New York (ET) entry window</p>
                      </div>
                      <GoldSwitch
                        checked={draft.tradingHours.enabled}
                        onChange={(enabled) =>
                          setDraft((p) => ({ ...p, tradingHours: { ...p.tradingHours, enabled } }))
                        }
                        label="Enable trading hours rule"
                      />
                    </div>
                    {draft.tradingHours.enabled && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="time"
                          aria-label="Trading hours start"
                          value={draft.tradingHours.start}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              tradingHours: { ...p.tradingHours, start: e.target.value },
                            }))
                          }
                          className={inputPill}
                        />
                        <span className="text-[12px] text-faint">to</span>
                        <input
                          type="time"
                          aria-label="Trading hours end"
                          value={draft.tradingHours.end}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              tradingHours: { ...p.tradingHours, end: e.target.value },
                            }))
                          }
                          className={inputPill}
                        />
                      </div>
                    )}
                  </div>

                  {/* Start my day cutoff */}
                  <div className="space-y-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[14px] font-medium text-ink">Start my day</p>
                        <p className="text-[12px] text-faint">Prep or first log cutoff (ET)</p>
                      </div>
                      <GoldSwitch
                        checked={draft.startMyDayCutoff.enabled}
                        onChange={(enabled) =>
                          setDraft((p) => ({ ...p, startMyDayCutoff: { ...p.startMyDayCutoff, enabled } }))
                        }
                        label="Enable start my day cutoff"
                      />
                    </div>
                    {draft.startMyDayCutoff.enabled && (
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] text-faint">Before</span>
                        <input
                          type="time"
                          aria-label="Start my day cutoff time"
                          value={draft.startMyDayCutoff.time}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              startMyDayCutoff: { ...p.startMyDayCutoff, time: e.target.value },
                            }))
                          }
                          className={inputPill}
                        />
                      </div>
                    )}
                  </div>

                  {/* Require Playbook */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <div>
                      <p className="text-[14px] font-medium text-ink">Link playbook</p>
                      <p className="text-[12px] text-faint">Every trade tagged with a setup</p>
                    </div>
                    <GoldSwitch
                      checked={draft.requirePlaybook}
                      onChange={(requirePlaybook) => setDraft((p) => ({ ...p, requirePlaybook }))}
                      label="Require playbook setup"
                    />
                  </div>

                  {/* Require Stop Loss */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <div>
                      <p className="text-[14px] font-medium text-ink">Stop loss set</p>
                      <p className="text-[12px] text-faint">Stop price recorded on every trade</p>
                    </div>
                    <GoldSwitch
                      checked={draft.requireStopLoss}
                      onChange={(requireStopLoss) => setDraft((p) => ({ ...p, requireStopLoss }))}
                      label="Require stop loss"
                    />
                  </div>

                  {/* Max loss per trade */}
                  <div className="space-y-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[14px] font-medium text-ink">Max loss per trade</p>
                        <p className="text-[12px] text-faint">Single-trade net loss limit</p>
                      </div>
                      <GoldSwitch
                        checked={draft.maxLossPerTrade.enabled}
                        onChange={(enabled) =>
                          setDraft((p) => ({ ...p, maxLossPerTrade: { ...p.maxLossPerTrade, enabled } }))
                        }
                        label="Enable max loss per trade"
                      />
                    </div>
                    {draft.maxLossPerTrade.enabled && (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Segmented<"usd" | "pct">
                          value={draft.maxLossPerTrade.mode}
                          onChange={(mode) =>
                            setDraft((p) => ({ ...p, maxLossPerTrade: { ...p.maxLossPerTrade, mode } }))
                          }
                          options={[
                            { id: "usd", label: sym },
                            { id: "pct", label: "%" },
                          ]}
                          label="Max loss per trade unit"
                          layoutId="disc-max-loss-mode"
                          size="sm"
                          role="radiogroup"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label="Max loss per trade value"
                          value={draft.maxLossPerTrade.value || ""}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setDraft((p) => ({
                              ...p,
                              maxLossPerTrade: {
                                ...p.maxLossPerTrade,
                                value: Number.isFinite(val) ? Math.max(0, val) : 0,
                              },
                            }));
                          }}
                          placeholder={draft.maxLossPerTrade.mode === "pct" ? "1.0" : "300"}
                          className={cn(inputPill, "w-28")}
                        />
                      </div>
                    )}
                  </div>

                  {/* Max loss per day (all accounts) */}
                  <div className="space-y-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[14px] font-medium text-ink">Daily loss cap</p>
                        <p className="text-[12px] text-faint">Combined net loss across all accounts</p>
                      </div>
                      <GoldSwitch
                        checked={draft.maxLossPerDayAllAccounts.enabled}
                        onChange={(enabled) =>
                          setDraft((p) => ({
                            ...p,
                            maxLossPerDayAllAccounts: { ...p.maxLossPerDayAllAccounts, enabled },
                          }))
                        }
                        label="Enable daily loss cap across all accounts"
                      />
                    </div>
                    {draft.maxLossPerDayAllAccounts.enabled && (
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-muted">{sym}</span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label="Combined daily loss cap"
                          value={draft.maxLossPerDayAllAccounts.value || ""}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setDraft((p) => ({
                              ...p,
                              maxLossPerDayAllAccounts: {
                                ...p.maxLossPerDayAllAccounts,
                                value: Number.isFinite(val) ? Math.max(0, val) : 0,
                              },
                            }));
                          }}
                          placeholder="600"
                          className={cn(inputPill, "w-32")}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Manual Rules */}
              <section className="space-y-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                  Manual checklist rules
                </p>

                <div className="divide-y divide-line-soft overflow-hidden rounded-[16px] border border-line bg-surface">
                  {draft.manualRules.map((mr) => (
                    <div key={mr.id} className="flex items-center gap-3 px-4 py-3">
                      <GoldSwitch
                        checked={mr.enabled}
                        onChange={() => toggleManualEnabled(mr.id)}
                        label={`Toggle ${mr.label}`}
                      />
                      <input
                        type="text"
                        value={mr.label}
                        aria-label="Manual rule label"
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            manualRules: p.manualRules.map((item) =>
                              item.id === mr.id ? { ...item, label: e.target.value } : item,
                            ),
                          }))
                        }
                        className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-ink outline-none placeholder:text-faint"
                      />
                      <button
                        type="button"
                        onClick={() => removeManualRule(mr.id)}
                        aria-label={`Remove ${mr.label}`}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-ink/[0.06] hover:text-ink"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}

                  <div className="flex items-center gap-2 px-4 py-3">
                    <input
                      ref={manualInputRef}
                      type="text"
                      value={newRuleText}
                      onChange={(e) => setNewRuleText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addManualRule();
                        }
                      }}
                      placeholder="Add trading rule (e.g. 2 losses and I'm done)"
                      className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-faint"
                    />
                    <button
                      type="button"
                      onClick={addManualRule}
                      disabled={!newRuleText.trim()}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-gold/30 bg-gold/[0.09] px-3 text-[12px] font-medium text-gold-deep transition-colors hover:bg-gold/[0.16] disabled:opacity-40 dark:text-gold"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-line-soft px-5 py-3.5">
              <button type="button" onClick={onClose} className={btn}>
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className={btnPrimary}
              >
                {saving ? "Saving…" : "Save rules"}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

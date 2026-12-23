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
import { calendarUtcDate } from "@/lib/tz";
import { cn, uid } from "@/lib/utils";
import type { StatUnit } from "@/lib/stats";
import {
  CheckIcon,
  FlameIcon,
  PlusIcon,
  SlidersIcon,
  TrashIcon,
  XIcon,
} from "@/components/ui/icons";
import { btn, btnPrimary, Segmented } from "@/components/lab/lab-ui";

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

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHumanDate(dateKey: string): string {
  const dt = calendarUtcDate(dateKey);
  return `${DAYS_SHORT[dt.getUTCDay()]}, ${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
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
/*  Heatmap cell styling (pure Gold intensity scale)                   */
/* ------------------------------------------------------------------ */

function heatmapCellClass(day: HeatmapDay): string {
  if (day.isFuture) {
    return "border border-dashed border-line-soft/60 bg-transparent opacity-35";
  }
  if (!day.scheduled && !day.hasActivity) {
    return "border border-line-soft/50 bg-ink/[0.02] in-[[data-theme='light']]:bg-black/[0.02]";
  }
  if (day.level === 4) {
    return "border border-gold-strong bg-gold-strong";
  }
  if (day.level === 3) {
    return "border border-gold/55 bg-gold/[0.68]";
  }
  if (day.level === 2) {
    return "border border-gold/40 bg-gold/[0.42]";
  }
  if (day.level === 1) {
    return "border border-gold/25 bg-gold/[0.20]";
  }
  if (day.rulesTotal > 0 && day.rulesFollowed === 0) {
    return "border border-line bg-ink/[0.08] in-[[data-theme='light']]:bg-black/[0.08]";
  }
  return "border border-line-soft bg-ink/[0.04] in-[[data-theme='light']]:bg-black/[0.035]";
}

/* ------------------------------------------------------------------ */
/*  Main Component                                                     */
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
  onSaveRules,
  onToggleManualRule,
}: DisciplineRulesTrackerProps) {
  const reduce = useReducedMotion();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focusManualOnOpen, setFocusManualOnOpen] = useState(false);
  const [hoveredDay, setHoveredDay] = useState<{ day: HeatmapDay; colIdx: number } | null>(null);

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
        heatmapWeeks: 20,
      }),
    [entries, allEntries, challenges, startingEquity, currency, rawRules, plans, dailyPlans, dayLogs],
  );

  // Organize dailyHeatmap into 20 week columns (each 7 days Mon..Sun)
  const { weekColumns, monthMarkers } = useMemo(() => {
    const cols: HeatmapDay[][] = [];
    for (let i = 0; i < progress.dailyHeatmap.length; i += 7) {
      cols.push(progress.dailyHeatmap.slice(i, i + 7));
    }
    const markers: { colIdx: number; label: string }[] = [];
    let lastMonth = -1;
    cols.forEach((col, colIdx) => {
      const first = col[0];
      if (!first) return;
      const m = calendarUtcDate(first.date).getUTCMonth();
      if (m !== lastMonth) {
        if (markers.length === 0 || colIdx - markers[markers.length - 1]!.colIdx >= 2) {
          markers.push({ colIdx, label: MONTHS_SHORT[m]! });
        }
        lastMonth = m;
      }
    });
    return { weekColumns: cols, monthMarkers: markers };
  }, [progress.dailyHeatmap]);

  const todayDow = useMemo(
    () => calendarUtcDate(progress.today).getUTCDay(),
    [progress.today],
  );

  const todayManualRules = useMemo(
    () =>
      progress.rules.manualRules.filter(
        (r) =>
          r.enabled &&
          r.label.trim().length > 0 &&
          (r.days.length === 0 || r.days.includes(todayDow)),
      ),
    [progress.rules.manualRules, todayDow],
  );

  const hasAnyEnabledManualRules = useMemo(
    () => progress.rules.manualRules.some((r) => r.enabled && r.label.trim().length > 0),
    [progress.rules.manualRules],
  );

  const todayChecks = progress.rules.manualRuleChecks[progress.today] ?? {};

  const openEditor = (focusManual = false) => {
    setFocusManualOnOpen(focusManual);
    setSheetOpen(true);
  };

  const todayPct = Math.round(progress.todaySummary.ratio * 100);

  return (
    <div className="space-y-5">
      {/* 1. Top Summary Strip (Gold & White) */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: IOS_EASE }}
        className="panel overflow-hidden"
        aria-label="Discipline progress summary"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Rules &amp; Discipline
            </p>
            <h2 className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-ink">
              Progress tracker
            </h2>
          </div>

          <button
            type="button"
            onClick={() => openEditor(false)}
            className={cn(btn, "h-9 px-3.5 text-[13px]")}
          >
            <SlidersIcon className="h-3.5 w-3.5 text-gold" />
            Edit rules
          </button>
        </div>

        <dl className="grid grid-cols-1 gap-px border-t border-line-soft bg-line-soft sm:grid-cols-3">
          {/* Current Streak */}
          <div className="bg-surface px-5 py-4 sm:px-6">
            <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
              <FlameIcon className="h-3.5 w-3.5 text-gold" />
              Current streak
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="kpi num text-[26px] font-semibold leading-none text-ink">
                {progress.journalStreak.current}
              </span>
              <span className="text-[13px] text-muted">
                {progress.journalStreak.current === 1 ? "day" : "days"}
              </span>
            </dd>
            <dd className="num mt-1.5 text-[12px] text-faint">
              Best {progress.journalStreak.best}d
            </dd>
          </div>

          {/* Rules Followed Today */}
          <div className="bg-surface px-5 py-4 sm:px-6">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
              Rules followed today
            </dt>
            <dd className="mt-1.5 flex items-baseline justify-between gap-2">
              <span className="kpi num text-[26px] font-semibold leading-none text-ink">
                {progress.todaySummary.total > 0
                  ? `${progress.todaySummary.followed} / ${progress.todaySummary.total}`
                  : "—"}
              </span>
              {progress.todaySummary.total > 0 && (
                <span className="num text-[12px] font-medium text-gold-deep dark:text-gold">
                  {todayPct}%
                </span>
              )}
            </dd>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line-soft">
              <div
                className="h-full rounded-full bg-gold-strong transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
                style={{ width: `${progress.todaySummary.total > 0 ? todayPct : 0}%` }}
              />
            </div>
          </div>

          {/* Overall Follow Rate */}
          <div className="bg-surface px-5 py-4 sm:px-6">
            <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
              Overall follow rate
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="kpi num text-[26px] font-semibold leading-none text-ink">
                {progress.overallFollowRatePct !== null
                  ? `${progress.overallFollowRatePct}%`
                  : "—"}
              </span>
            </dd>
            <dd className="num mt-1.5 text-[12px] text-faint">
              {progress.evaluatedDaysCount > 0
                ? `${progress.evaluatedDaysCount} ${progress.evaluatedDaysCount === 1 ? "day" : "days"} evaluated`
                : "20-week window"}
            </dd>
          </div>
        </dl>
      </motion.section>

      {/* 2. Gold Rule-Compliance Heatmap + Today's Manual Checklist */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.03, ease: IOS_EASE }}
          className={cn(
            "panel flex flex-col justify-between p-5 sm:p-6",
            hasAnyEnabledManualRules ? "lg:col-span-8" : "lg:col-span-12",
          )}
          aria-label="Rule compliance heatmap"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                Compliance
              </p>
              <h3 className="mt-0.5 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                Daily rule score
              </h3>
            </div>

            {/* Quiet Gold intensity legend */}
            <div className="flex items-center gap-1.5 text-[11px] text-faint" aria-label="Compliance intensity scale">
              <span>Less</span>
              <span className="h-2.5 w-2.5 rounded-[3px] border border-line-soft bg-ink/[0.04] in-[[data-theme='light']]:bg-black/[0.04]" />
              <span className="h-2.5 w-2.5 rounded-[3px] border border-gold/25 bg-gold/[0.20]" />
              <span className="h-2.5 w-2.5 rounded-[3px] border border-gold/40 bg-gold/[0.42]" />
              <span className="h-2.5 w-2.5 rounded-[3px] border border-gold/55 bg-gold/[0.68]" />
              <span className="h-2.5 w-2.5 rounded-[3px] border border-gold-strong bg-gold-strong" />
              <span>More</span>
            </div>
          </div>

          {/* Heatmap Grid */}
          <div className="relative mt-4">
            {/* Month labels row */}
            <div className="mb-1.5 grid grid-cols-[18px_1fr] items-end gap-2">
              <div />
              <div
                className="grid gap-[4px]"
                style={{ gridTemplateColumns: `repeat(${weekColumns.length}, minmax(0, 1fr))` }}
              >
                {weekColumns.map((_, colIdx) => {
                  const marker = monthMarkers.find((m) => m.colIdx === colIdx);
                  return (
                    <span
                      key={colIdx}
                      className="truncate text-[10.5px] font-medium text-faint"
                    >
                      {marker?.label ?? ""}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-[18px_1fr] gap-2">
              {/* Weekday labels (Mon, Wed, Fri) */}
              <div className="grid grid-rows-7 gap-[4px] text-[10px] font-medium text-faint">
                <span className="flex items-center">M</span>
                <span />
                <span className="flex items-center">W</span>
                <span />
                <span className="flex items-center">F</span>
                <span />
                <span />
              </div>

              {/* 20-week × 7-day grid */}
              <div
                className="grid gap-[4px]"
                style={{ gridTemplateColumns: `repeat(${weekColumns.length}, minmax(0, 1fr))` }}
                onMouseLeave={() => setHoveredDay(null)}
              >
                {weekColumns.map((col, colIdx) => (
                  <div key={col[0]?.date ?? colIdx} className="grid grid-rows-7 gap-[4px]">
                    {col.map((day) => {
                      const isHovered = hoveredDay?.day.date === day.date;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onMouseEnter={() => setHoveredDay({ day, colIdx })}
                          onFocus={() => setHoveredDay({ day, colIdx })}
                          onBlur={() => setHoveredDay((cur) => (cur?.day.date === day.date ? null : cur))}
                          aria-label={
                            day.isFuture
                              ? `${formatHumanDate(day.date)}: upcoming`
                              : day.rulesTotal > 0
                                ? `${formatHumanDate(day.date)}: ${day.rulesFollowed} of ${day.rulesTotal} rules followed`
                                : `${formatHumanDate(day.date)}: ${day.scheduled ? "no rules evaluated" : "off day"}`
                          }
                          className={cn(
                            "h-[15px] w-full rounded-[3.5px] transition-[transform,border-color,opacity] duration-150 outline-none",
                            heatmapCellClass(day),
                            day.isToday && "ring-1 ring-gold ring-offset-1 ring-offset-surface",
                            isHovered && !day.isFuture && "scale-[1.15] border-gold-strong",
                          )}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            {/* Quiet hover inspector bar */}
            <div className="mt-3.5 flex min-h-[28px] flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line-soft bg-white/[0.02] px-3.5 py-1.5 text-[12px] in-[[data-theme='light']]:bg-black/[0.02]">
              {hoveredDay ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">
                      {formatHumanDate(hoveredDay.day.date)}
                    </span>
                    <span className="text-faint">·</span>
                    <span className="num text-muted">
                      {hoveredDay.day.isFuture
                        ? "Upcoming"
                        : hoveredDay.day.rulesTotal > 0
                          ? `${hoveredDay.day.rulesFollowed} / ${hoveredDay.day.rulesTotal} rules followed`
                          : hoveredDay.day.scheduled
                            ? "No activity logged"
                            : "Rest day"}
                    </span>
                  </div>
                  {hoveredDay.day.brokenLabels.length > 0 && (
                    <span className="truncate text-[11.5px] text-faint">
                      Missed: {hoveredDay.day.brokenLabels.join(", ")}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-faint">Hover any day to inspect rule compliance.</span>
              )}
            </div>
          </div>
        </motion.section>

        {/* 3. Today's Manual Trading Checklist Card (only when enabled manual rules exist) */}
        {hasAnyEnabledManualRules && (
          <motion.section
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.05, ease: IOS_EASE }}
            className="panel flex flex-col overflow-hidden lg:col-span-4"
            aria-label="Today's manual trading checklist"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line-soft px-5 py-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                  Today
                </p>
                <h3 className="mt-0.5 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                  Manual checklist
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openEditor(true)}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-gold-deep transition-colors hover:bg-gold/10 dark:text-gold"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Add rule
              </button>
            </div>

            {todayManualRules.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-5 py-10 text-center text-[13px] text-faint">
                Rest day — no manual rules scheduled today.
              </div>
            ) : (
              <div className="divide-y divide-line-soft">
                {todayManualRules.map((rule) => {
                  const checked = todayChecks[rule.id] === true;
                  return (
                    <button
                      key={rule.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => void onToggleManualRule(progress.today, rule.id)}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink/[0.03] in-[[data-theme='light']]:hover:bg-black/[0.025]"
                    >
                      <span
                        className={cn(
                          "grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors duration-150",
                          checked
                            ? "border-gold-strong bg-gold-strong text-on-gold"
                            : "border-line-strong bg-raised hover:border-gold/70",
                        )}
                      >
                        {checked && <CheckIcon className="h-3 w-3" strokeWidth={2.6} />}
                      </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[13.5px] font-medium transition-colors",
                          checked ? "text-muted" : "text-ink",
                        )}
                      >
                        {rule.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </motion.section>
        )}
      </div>

      {/* 4. Per-Rule Coaching Table */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.07, ease: IOS_EASE }}
        className="panel overflow-hidden"
        aria-label="Rule coaching breakdown"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line-soft px-5 py-4 sm:px-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Coaching
            </p>
            <h3 className="mt-0.5 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Rule breakdown
            </h3>
          </div>
          <span className="num text-[12px] text-faint">
            {progress.ruleBreakdown.length}{" "}
            {progress.ruleBreakdown.length === 1 ? "active rule" : "active rules"}
          </span>
        </div>

        {progress.ruleBreakdown.length === 0 ? (
          <div className="px-6 py-10 text-center text-[13px] text-faint">
            No active rules configured. Open Edit rules to enable automated or manual checks.
          </div>
        ) : (
          <>
            {/* Desktop column header */}
            <div className="hidden border-b border-line-soft bg-white/[0.015] px-6 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint in-[[data-theme='light']]:bg-black/[0.015] md:grid md:grid-cols-[minmax(0,2.2fr)_minmax(130px,1.2fr)_72px_minmax(108px,1fr)_minmax(108px,1fr)] md:gap-4">
              <span>Rule &amp; condition</span>
              <span>Follow rate</span>
              <span className="text-right">Streak</span>
              <span className="text-right">Avg followed</span>
              <span className="text-right">Avg broken</span>
            </div>

            <div className="divide-y divide-line-soft">
              {progress.ruleBreakdown.map((row) => (
                <RuleCoachingRow
                  key={row.id}
                  row={row}
                  unit={unit}
                  currency={currency}
                />
              ))}
            </div>
          </>
        )}
      </motion.section>

      {/* 5. Edit Rules Sheet (self-contained Apple drawer) */}
      <EditRulesSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        rules={progress.rules}
        currency={currency}
        focusManualOnOpen={focusManualOnOpen}
        onSave={async (next) => {
          await onSaveRules(next);
          setSheetOpen(false);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Coaching Table Row                                                 */
/* ------------------------------------------------------------------ */

function RuleCoachingRow({
  row,
  unit,
  currency,
}: {
  row: RuleBreakdownRow;
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const followedVal = unit === "r" ? row.avgRWhenFollowed : row.avgPnlWhenFollowed;
  const brokenVal = unit === "r" ? row.avgRWhenBroken : row.avgPnlWhenBroken;
  const lowRate = row.followRatePct !== null && row.followRatePct < 30;

  const formatMetric = (val: number | null) => {
    if (val === null) return "—";
    if (unit === "r") return fmtR(val);
    if (val === 0) return formatMoney(0, currency);
    return formatSignedMoney(val, currency, { compact: true });
  };

  const metricTone = (val: number | null) => {
    if (val === null) return "text-faint";
    if (val > 0) return "text-profit";
    if (val < 0) return "text-loss";
    return "text-muted";
  };

  return (
    <div className="grid grid-cols-1 gap-3 px-5 py-4 transition-colors hover:bg-ink/[0.02] in-[[data-theme='light']]:hover:bg-black/[0.02] sm:px-6 md:grid-cols-[minmax(0,2.2fr)_minmax(130px,1.2fr)_72px_minmax(108px,1fr)_minmax(108px,1fr)] md:items-center md:gap-4">
      {/* Rule & Condition */}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[13.5px] font-medium text-ink">{row.label}</span>
          {lowRate && (
            <span className="rounded-full border border-gold/30 bg-gold/[0.08] px-2 py-0.5 text-[10.5px] font-medium text-gold-deep dark:text-gold">
              Needs focus or remove
            </span>
          )}
        </div>
        <p className="num mt-0.5 text-[11.5px] text-faint">
          {row.condition}
          {row.evaluatedDays > 0 && ` · ${row.followedDays}/${row.evaluatedDays}d`}
        </p>
      </div>

      {/* Follow Rate % + Gold bar */}
      <div className="flex items-center gap-3 md:flex-col md:items-stretch md:gap-1.5">
        <div className="flex items-center justify-between gap-2 text-[12.5px]">
          <span className="text-[11px] text-faint md:hidden">Follow rate</span>
          <span className={cn("num font-medium", row.followRatePct === null ? "text-faint" : "text-ink")}>
            {row.followRatePct !== null ? `${row.followRatePct}%` : "—"}
          </span>
        </div>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-soft md:flex-none">
          <div
            className="h-full rounded-full bg-gold-strong transition-[width] duration-300"
            style={{ width: `${row.followRatePct ?? 0}%` }}
          />
        </div>
      </div>

      {/* Streak + Avg Followed/Broken */}
      <div className="flex items-center justify-between gap-3 md:contents">
        <div className="md:text-right">
          <span className="mr-1.5 text-[11px] text-faint md:hidden">Streak</span>
          <span className={cn("num text-[13px] font-medium", row.currentStreak > 0 ? "text-ink" : "text-faint")}>
            {row.currentStreak > 0 ? `${row.currentStreak}d` : "—"}
          </span>
        </div>

        <div className="md:text-right">
          <span className="mr-1.5 text-[11px] text-faint md:hidden">Followed</span>
          <span className={cn("num text-[13px] font-medium", metricTone(followedVal))}>
            {formatMetric(followedVal)}
          </span>
        </div>

        <div className="md:text-right">
          <span className="mr-1.5 text-[11px] text-faint md:hidden">Broken</span>
          <span className={cn("num text-[13px] font-medium", metricTone(brokenVal))}>
            {formatMetric(brokenVal)}
          </span>
        </div>
      </div>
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

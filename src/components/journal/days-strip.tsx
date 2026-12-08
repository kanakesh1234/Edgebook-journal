"use client";

import { useMemo } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { JournalEntry } from "@/lib/types";
import { reviewStatusOf } from "@/lib/types";
import { addDays, relativeDayLabel } from "@/lib/format";
import { calendarUtcDate, nyDateKey } from "@/lib/tz";
import { weekLabel, weekTradingSlots } from "@/lib/review/period";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { Sym } from "./symbols";
import {
  dayShort,
  filterDayRecords,
  tradeTitle,
  type DayFilter,
  type DayRecord,
} from "./journal-model";
import type { Money } from "./journal-views";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

const DAY_FILTERS: { id: DayFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "planned", label: "Planned" },
  { id: "reviewed", label: "Reviewed" },
  { id: "to-review", label: "To review" },
];

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function tone(n: number): string {
  return n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted";
}

interface WeekPlanReviewStripProps {
  weekMonday: string;
  onWeekChange: (monday: string) => void;
  recordsByDate: Map<string, DayRecord>;
  selectedDate: string | null;
  onSelectDate: (date: string | null) => void;
  filter: DayFilter;
  onFilterChange: (f: DayFilter) => void;
  streak: number;
  money: Money;
  currentMonday: string;
}

export function WeekPlanReviewStrip({
  weekMonday,
  onWeekChange,
  recordsByDate,
  selectedDate,
  onSelectDate,
  filter,
  onFilterChange,
  streak,
  money,
  currentMonday,
}: WeekPlanReviewStripProps) {
  const reduce = useReducedMotion();
  const today = nyDateKey();
  const slots = useMemo(() => weekTradingSlots(weekMonday), [weekMonday]);
  const isCurrentWeek = weekMonday === currentMonday;

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EASE_IOS }}
      aria-label="Weekly plan to review strip"
      className="panel mb-6 p-4 sm:p-5"
    >
      {/* Top bar: week nav + streak + filter pills */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            aria-label="Previous week"
            whileTap={reduce ? undefined : { scale: 0.94 }}
            onClick={() => {
              haptic.selection();
              onWeekChange(addDays(weekMonday, -7));
            }}
            className="grid h-7 w-7 place-items-center rounded-full border border-line bg-raised text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <Sym name="chevronLeft" className="h-3.5 w-3.5" strokeWidth={2} />
          </motion.button>
          <span className="num px-1.5 text-[13px] font-semibold text-ink">
            {weekLabel(weekMonday)}
          </span>
          <motion.button
            type="button"
            aria-label="Next week"
            whileTap={reduce ? undefined : { scale: 0.94 }}
            onClick={() => {
              haptic.selection();
              onWeekChange(addDays(weekMonday, 7));
            }}
            className="grid h-7 w-7 place-items-center rounded-full border border-line bg-raised text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <Sym name="chevronRight" className="h-3.5 w-3.5" strokeWidth={2} />
          </motion.button>
          {!isCurrentWeek && (
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                onWeekChange(currentMonday);
              }}
              className="ml-1 rounded-full border border-line-soft bg-raised px-2.5 py-0.5 text-[11.5px] font-medium text-gold transition-colors hover:border-gold/50"
            >
              This week
            </button>
          )}
          {streak > 0 && (
            <span className="num ml-1.5 inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.08] px-2.5 py-0.5 text-[11.5px] font-semibold text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
              {streak}d streak
            </span>
          )}
        </div>

        {/* Status filter pills */}
        <div
          role="tablist"
          aria-label="Filter days"
          className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-line bg-raised p-0.5 [scrollbar-width:none]"
        >
          {DAY_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  haptic.selection();
                  onFilterChange(f.id);
                }}
                className={cn(
                  "relative isolate shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors",
                  active ? "text-ink" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="journal-day-filter"
                    transition={{ type: "spring", stiffness: 520, damping: 38 }}
                    className="absolute inset-0 -z-10 rounded-full border border-line-strong bg-surface shadow-xs"
                  />
                )}
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mon–Fri 5-column strip */}
      <div className="grid grid-cols-5 gap-2">
        {slots.map((date) => {
          const rec = recordsByDate.get(date);
          const dt = calendarUtcDate(date);
          const dayName = WEEKDAY_SHORT[dt.getUTCDay()];
          const dayNum = dt.getUTCDate();
          const isToday = date === today;
          const isSelected = selectedDate === date;
          const hasPlan = rec?.hasPlan ?? false;
          const tradeCount = rec?.trades.length ?? 0;
          const isNoTrade = rec?.noTrade != null && tradeCount === 0;
          const isReviewed = rec?.reviewState === "reviewed" || rec?.reviewState === "no-trade";
          const isToReview = rec?.reviewState === "to-review";

          return (
            <motion.button
              key={date}
              type="button"
              whileTap={reduce ? undefined : { scale: 0.97 }}
              onClick={() => {
                haptic.selection();
                onSelectDate(isSelected ? null : date);
              }}
              aria-pressed={isSelected}
              className={cn(
                "group flex flex-col justify-between rounded-[12px] border p-2.5 text-left transition-colors sm:p-3",
                isSelected
                  ? "border-gold bg-gold/[0.08]"
                  : isToday
                    ? "border-gold/45 bg-raised hover:border-gold/70"
                    : "border-line-soft bg-raised/65 hover:border-line-strong hover:bg-raised",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  {dayName}
                </span>
                <span
                  className={cn(
                    "num text-[11.5px] font-semibold",
                    isToday ? "text-gold" : "text-faint",
                  )}
                >
                  {dayNum}
                </span>
              </div>

              <div className="my-2 min-h-[20px]">
                {tradeCount > 0 && rec ? (
                  <p className={cn("num truncate text-[13px] font-semibold sm:text-[14px]", tone(rec.net))}>
                    {money(rec.net)}
                  </p>
                ) : isNoTrade ? (
                  <p className="truncate text-[11.5px] font-medium text-muted">No trade</p>
                ) : (
                  <p className="num text-[13px] text-faint">—</p>
                )}
              </div>

              {/* 3-step Plan -> Trade -> Review micro dots */}
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1" aria-label="Plan, trade, review status">
                  <span
                    title={hasPlan ? "Planned" : "No plan"}
                    className={cn("h-1.5 w-1.5 rounded-full", hasPlan ? "bg-gold" : "bg-line")}
                  />
                  <span
                    title={tradeCount > 0 ? `${tradeCount} trades` : isNoTrade ? "No trade logged" : "No trades"}
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      tradeCount > 0 && rec
                        ? rec.net > 0
                          ? "bg-profit"
                          : rec.net < 0
                            ? "bg-loss"
                            : "bg-muted"
                        : isNoTrade
                          ? "bg-muted"
                          : "bg-line",
                    )}
                  />
                  <span
                    title={isReviewed ? "Reviewed" : isToReview ? "Needs review" : "No review"}
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isReviewed ? "bg-profit" : isToReview ? "bg-gold" : "bg-line",
                    )}
                  />
                </div>
                {tradeCount > 0 && (
                  <span className="num hidden text-[10.5px] text-faint sm:inline">
                    {tradeCount}t
                  </span>
                )}
              </div>
            </motion.button>
          );
        })}
      </div>
    </motion.section>
  );
}

interface DaysFeedProps {
  records: DayRecord[];
  filter: DayFilter;
  selectedDate: string | null;
  onClearSelectedDate: () => void;
  onOpenTrade: (entry: JournalEntry) => void;
  onOpenDayInTrades: (date: string) => void;
  money: Money;
}

export function DaysFeed({
  records,
  filter,
  selectedDate,
  onClearSelectedDate,
  onOpenTrade,
  onOpenDayInTrades,
  money,
}: DaysFeedProps) {
  const reduce = useReducedMotion();

  const visible = useMemo(() => {
    if (selectedDate) {
      const hit = records.find((r) => r.date === selectedDate);
      return hit ? [hit] : [];
    }
    return filterDayRecords(records, filter);
  }, [records, filter, selectedDate]);

  if (visible.length === 0) {
    return (
      <div className="panel flex flex-col items-center justify-center px-6 py-12 text-center">
        <p className="text-[14px] font-medium text-ink">
          {selectedDate ? `Nothing logged for ${dayShort(selectedDate)}` : "No matching days"}
        </p>
        {selectedDate && (
          <button
            type="button"
            onClick={onClearSelectedDate}
            className="mt-2.5 text-[12.5px] font-medium text-gold hover:underline"
          >
            Show all days
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {selectedDate && (
        <div className="flex items-center justify-between px-1 text-[12.5px]">
          <span className="font-medium text-muted">
            Showing <strong className="text-ink">{dayShort(selectedDate)}</strong>
          </span>
          <button
            type="button"
            onClick={onClearSelectedDate}
            className="font-medium text-gold hover:underline"
          >
            All days
          </button>
        </div>
      )}

      {visible.map((rec, idx) => {
        const rel = relativeDayLabel(rec.date);
        const primaryPlan = rec.plans[0];

        return (
          <motion.article
            key={rec.date}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: Math.min(idx * 0.03, 0.18), ease: EASE_IOS }}
            className="panel p-4 sm:p-5"
          >
            {/* Day header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                  {dayShort(rec.date)}
                </h3>
                {rel && <span className="text-[12px] font-medium text-gold">{rel}</span>}
                {rec.hasPlan && (
                  <span className="rounded-full border border-gold/30 bg-gold/[0.08] px-2 py-0.5 text-[11px] font-medium text-gold">
                    Planned
                  </span>
                )}
                {rec.reviewState === "reviewed" && (
                  <span className="rounded-full border border-profit/30 bg-profit/[0.08] px-2 py-0.5 text-[11px] font-medium text-profit">
                    Reviewed
                  </span>
                )}
                {rec.reviewState === "to-review" && (
                  <span className="rounded-full border border-gold/30 bg-gold/[0.08] px-2 py-0.5 text-[11px] font-medium text-gold">
                    {rec.unreviewedCount} to review
                  </span>
                )}
                {rec.reviewState === "no-trade" && (
                  <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-[11px] font-medium text-muted">
                    No trade
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {rec.trades.length > 0 && (
                  <div className="text-right">
                    <span className={cn("num text-[15px] font-semibold", tone(rec.net))}>
                      {money(rec.net)}
                    </span>
                    <span className="num ml-2 text-[12px] text-faint">
                      {rec.trades.length}t{rec.avgR != null ? ` · ${rec.avgR > 0 ? "+" : ""}${rec.avgR.toFixed(1)}R` : ""}
                    </span>
                  </div>
                )}
                {rec.trades.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenDayInTrades(rec.date)}
                    className="text-[12px] font-medium text-muted transition-colors hover:text-gold"
                  >
                    Trades →
                  </button>
                )}
              </div>
            </div>

            {/* Plan snippet */}
            {primaryPlan && (primaryPlan.thesis || primaryPlan.expectedSetup) && (
              <div className="mt-3 flex items-center gap-2 rounded-[10px] border border-line-soft bg-raised/60 px-3 py-2 text-[12.5px]">
                <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-gold">
                  Plan
                </span>
                {primaryPlan.bias && (
                  <span className="shrink-0 rounded bg-surface px-1.5 py-px text-[11px] font-medium capitalize text-muted">
                    {primaryPlan.bias}
                  </span>
                )}
                <p className="min-w-0 truncate text-muted">
                  {primaryPlan.thesis || primaryPlan.expectedSetup}
                </p>
              </div>
            )}

            {/* No-trade reason */}
            {rec.noTrade && rec.trades.length === 0 && rec.noTrade.reason && (
              <p className="mt-2.5 text-[13px] text-muted">{rec.noTrade.reason}</p>
            )}

            {/* Trades list */}
            {rec.trades.length > 0 && (
              <div className="mt-3 divide-y divide-line-soft border-t border-line-soft pt-1">
                {rec.trades.map((t) => {
                  const unreviewed = (t.reviewStatus ?? reviewStatusOf(t)) !== "reviewed";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onOpenTrade(t)}
                      className="flex w-full items-center justify-between gap-3 rounded-[8px] px-1.5 py-2 text-left transition-colors hover:bg-ink/[0.035]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            unreviewed ? "bg-gold" : "bg-profit/70",
                          )}
                          aria-hidden
                        />
                        <span className="truncate text-[13.5px] font-medium capitalize text-ink">
                          {tradeTitle(t)}
                        </span>
                        {t.setup && (
                          <span className="hidden truncate text-[12px] text-faint sm:inline">
                            · {t.setup}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        {t.rr != null && (
                          <span className="num text-[12px] text-faint">
                            {t.rr > 0 ? "+" : ""}
                            {t.rr}R
                          </span>
                        )}
                        <span className={cn("num text-[13.5px] font-semibold", tone(t.pnl))}>
                          {money(t.pnl)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </motion.article>
        );
      })}
    </div>
  );
}

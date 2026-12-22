"use client";

import { motion, useReducedMotion } from "motion/react";
import { formatDateMedium, formatSignedMoney, todayKey, weekdayShort } from "@/lib/format";
import { calendarUtcDate } from "@/lib/tz";
import type { WeekDayStripItem } from "@/lib/daily-note";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AnchoredPopover } from "./daily-note-popover";

interface WeekStripProps {
  days: WeekDayStripItem[];
  selectedDate: string;
  currency: CurrencyCode;
  hideBalances: boolean;
  onSelectDate: (date: string) => void;
  onShiftWeek: (deltaDays: number) => void;
}

function dotClass(status: WeekDayStripItem["status"]): string {
  switch (status) {
    case "profit":
      return "bg-profit";
    case "loss":
      return "bg-loss";
    case "breakeven":
      return "bg-muted";
    case "no-trade":
      return "border-[1.5px] border-muted bg-transparent";
    case "empty":
    default:
      return "bg-line-strong";
  }
}

export function WeekStrip({
  days,
  selectedDate,
  currency,
  hideBalances,
  onSelectDate,
  onShiftWeek,
}: WeekStripProps) {
  const reduced = useReducedMotion();
  const today = todayKey();

  // Show weekends (Sat/Sun) only if they have data or are currently selected.
  const visibleDays = days.filter((item) => {
    const dow = calendarUtcDate(item.date).getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    if (!isWeekend) return true;
    return item.status !== "empty" || item.hasNote || item.date === selectedDate;
  });

  // Disable advancing past the week containing today.
  const lastDay = days[days.length - 1]?.date;
  const canGoNext = Boolean(lastDay && lastDay < today);

  return (
    <div className="flex items-center gap-1">
      <motion.button
        type="button"
        whileTap={reduced ? undefined : { scale: 0.94 }}
        onClick={() => onShiftWeek(-7)}
        aria-label="Previous week"
        className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-well-hover hover:text-ink"
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </motion.button>

      <div className="flex items-center gap-1" role="listbox" aria-label="Trading week">
        {visibleDays.map((item) => {
          const isSelected = item.date === selectedDate;
          const isFuture = item.date > today;
          const isToday = item.date === today;
          const dayNum = Number(item.date.slice(8, 10));
          const wd = weekdayShort(item.date).slice(0, 2);

          const pnlText =
            item.netPnl === null
              ? item.status === "no-trade"
                ? "No trade"
                : "–"
              : formatSignedMoney(item.netPnl, currency, { masked: hideBalances });

          const pnlTone =
            item.netPnl === null || hideBalances
              ? "text-ink"
              : item.netPnl > 0
                ? "text-profit"
                : item.netPnl < 0
                  ? "text-loss"
                  : "text-ink";

          return (
            <AnchoredPopover
              key={item.date}
              hoverDelay={150}
              disabled={isFuture}
              content={
                <div className="min-w-[152px] space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-medium text-muted">{formatDateMedium(item.date)}</span>
                    <span className={cn("num text-[13px] font-semibold", pnlTone)}>{pnlText}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-line-soft pt-2 text-[11px]">
                    <div>
                      <div className="text-muted">Trades</div>
                      <div className="num text-ink">{item.tradeCount > 0 ? item.tradeCount : "–"}</div>
                    </div>
                    <div>
                      <div className="text-muted">Rules</div>
                      <div className="num text-ink">
                        {item.hasNote && item.rulesTotal > 0 ? `${item.rulesKept}/${item.rulesTotal}` : "–"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Mood</div>
                      <div className="truncate text-ink">{item.mood ?? "–"}</div>
                    </div>
                  </div>
                </div>
              }
              trigger={({ closePopover, ...triggerProps }) => (
                <motion.button
                  {...triggerProps}
                  type="button"
                  role="option"
                  disabled={isFuture}
                  aria-selected={isSelected}
                  aria-disabled={isFuture}
                  aria-label={`${formatDateMedium(item.date)}, ${isFuture ? "future" : pnlText}`}
                  whileTap={reduced || isFuture ? undefined : { scale: 0.97 }}
                  onClick={() => {
                    if (isFuture) return;
                    closePopover();
                    onSelectDate(item.date);
                  }}
                  className={cn(
                    "relative flex h-10 min-w-[40px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 transition-colors",
                    isFuture
                      ? "cursor-not-allowed opacity-30 text-muted"
                      : isSelected
                        ? "bg-gold/[0.14] text-ink ring-1 ring-gold/45"
                        : "text-muted hover:bg-well-hover hover:text-ink",
                  )}
                >
                  <span className={cn("text-[11px] leading-none", isSelected ? "font-semibold text-gold" : isToday ? "text-gold" : "text-muted")}>
                    {wd}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className={cn("num text-[11px] leading-none", isSelected ? "font-semibold text-ink" : "text-ink/85")}>
                      {dayNum}
                    </span>
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClass(item.status))} />
                  </div>
                </motion.button>
              )}
            />
          );
        })}
      </div>

      <motion.button
        type="button"
        disabled={!canGoNext}
        whileTap={reduced || !canGoNext ? undefined : { scale: 0.94 }}
        onClick={() => canGoNext && onShiftWeek(7)}
        aria-label="Next week"
        className={cn(
          "grid h-8 w-7 shrink-0 place-items-center rounded-lg transition-colors",
          canGoNext
            ? "text-muted hover:bg-well-hover hover:text-ink"
            : "cursor-not-allowed text-muted opacity-30",
        )}
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </motion.button>
    </div>
  );
}

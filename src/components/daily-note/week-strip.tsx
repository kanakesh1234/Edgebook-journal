"use client";

import { motion, useReducedMotion } from "motion/react";
import { formatDateMedium, formatSignedMoney, todayKey, weekdayShort } from "@/lib/format";
import { calendarUtcDate } from "@/lib/tz";
import type { WeekDayStripItem } from "@/lib/daily-note";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "./daily-note-icons";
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
        className="grid h-9 w-8 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-well-hover hover:text-ink"
      >
        <ChevronLeftIcon className="h-4 w-4" />
      </motion.button>

      <div className="flex items-center gap-1" role="listbox" aria-label="Trading week">
        {visibleDays.map((item) => {
          const isSelected = item.date === selectedDate;
          const isFuture = item.date > today;
          const isToday = item.date === today;
          const dayNum = Number(item.date.slice(8, 10));
          const wd = weekdayShort(item.date).slice(0, 1);

          const pnlText =
            item.netPnl === null
              ? item.status === "no-trade"
                ? "No trades"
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
              hoverDelay={140}
              disabled={isFuture}
              content={
                <div className="min-w-[200px] space-y-2.5 text-[15px]">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-medium text-muted">{formatDateMedium(item.date)}</span>
                    <span className={cn("tabular font-semibold", pnlTone)}>{pnlText}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3 border-t border-line-soft pt-2.5 text-[15px]">
                    <div>
                      <div className="text-muted">Trades</div>
                      <div className="tabular font-medium text-ink">
                        {item.tradeCount > 0 ? item.tradeCount : "–"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Rules</div>
                      <div className="tabular font-medium text-ink">
                        {item.hasNote && item.rulesTotal > 0
                          ? `${item.rulesKept}/${item.rulesTotal}`
                          : "–"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Mind</div>
                      <div className="truncate font-medium text-ink">{item.mood ?? "–"}</div>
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
                    "relative flex h-11 min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 transition-colors",
                    isFuture
                      ? "cursor-not-allowed opacity-30 text-muted"
                      : isSelected
                        ? "bg-gold/[0.15] text-ink ring-1 ring-gold/45"
                        : "text-muted hover:bg-well-hover hover:text-ink",
                  )}
                >
                  <span
                    className={cn(
                      "text-[15px] leading-none",
                      isSelected
                        ? "font-semibold text-gold"
                        : isToday
                          ? "font-medium text-gold"
                          : "text-muted",
                    )}
                  >
                    {wd}
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={cn(
                        "tabular text-[15px] leading-none",
                        isSelected ? "font-semibold text-ink" : "font-medium text-ink/85",
                      )}
                    >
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
          "grid h-9 w-8 shrink-0 place-items-center rounded-xl transition-colors",
          canGoNext
            ? "text-muted hover:bg-well-hover hover:text-ink"
            : "cursor-not-allowed text-muted opacity-30",
        )}
      >
        <ChevronRightIcon className="h-4 w-4" />
      </motion.button>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { computeSlices, type SliceKind, type StatUnit } from "@/lib/stats";
import { formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const SLICE_OPTIONS: { id: SliceKind; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "session", label: "Session" },
  { id: "time", label: "Time" },
  { id: "symbol", label: "Symbol" },
  { id: "frequency", label: "Frequency" },
  { id: "hold", label: "Hold time" },
  { id: "size", label: "Size" },
  { id: "month", label: "Month" },
  { id: "weekOfMonth", label: "Week of month" },
  { id: "side", label: "Side" },
];

function formatSignedR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

export function SliceBreakdown({
  entries,
  unit,
  currency,
  className,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [slice, setSlice] = useState<SliceKind>("day");

  const rows = useMemo(() => {
    const raw = computeSlices(entries, slice);
    return [...raw].sort((a, b) => {
      const va = unit === "r" ? a.totalR : a.netPnl;
      const vb = unit === "r" ? b.totalR : b.netPnl;
      return vb - va;
    });
  }, [entries, slice, unit]);

  return (
    <section className={cn("panel overflow-hidden", className)} aria-label="Performance breakdown">
      <div className="flex flex-col gap-3 border-b border-line-soft px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Breakdown</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Slice expectancy across {SLICE_OPTIONS.length} dimensions
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Slice dimension"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          {SLICE_OPTIONS.map((opt) => {
            const active = slice === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (!active) haptic.selection();
                  setSlice(opt.id);
                }}
                className={cn(
                  "relative isolate shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                  active ? "text-on-gold" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="slice-pill"
                    transition={
                      reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }
                    }
                    className="absolute inset-0 -z-10 rounded-full bg-gold-strong shadow-xs"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="px-6 py-12 text-center text-[14px] text-faint">
          No trades available for this breakdown.
        </div>
      ) : (
        <div className="divide-y divide-line-soft">
          <div className="grid grid-cols-[minmax(110px,1.2fr)_64px_92px] items-center gap-4 px-6 py-3 text-[11px] font-medium uppercase tracking-[0.08em] text-faint sm:grid-cols-[minmax(160px,1.4fr)_120px_80px_80px_120px]">
            <span>Segment</span>
            <span className="hidden text-right sm:inline">Expectancy</span>
            <span className="text-right">Trades</span>
            <span className="hidden text-right sm:inline">Win %</span>
            <span className="text-right">Net ({unit === "r" ? "R" : currency})</span>
          </div>

          {rows.map((row) => {
            const net = unit === "r" ? row.totalR : row.netPnl;
            const avg = unit === "r" ? row.avgR : row.avgPnl;
            const tone = net > 0 ? "profit" : net < 0 ? "loss" : "neutral";

            return (
              <div
                key={row.key}
                className="grid grid-cols-[minmax(110px,1.2fr)_64px_92px] items-center gap-4 px-6 py-4 transition-colors hover:bg-well sm:grid-cols-[minmax(160px,1.4fr)_120px_80px_80px_120px]"
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
                    {row.label}
                  </p>
                  <p className="num mt-0.5 text-[12px] text-faint sm:hidden">
                    {Math.round(row.winRate * 100)}% win
                    {avg != null
                      ? ` · ${unit === "r" ? formatSignedR(avg) : formatSignedMoney(avg, currency, { compact: true })}`
                      : ""}
                  </p>
                </div>

                <span
                  className={cn(
                    "num hidden text-right text-[14px] font-medium sm:inline",
                    avg != null && avg > 0
                      ? "text-profit"
                      : avg != null && avg < 0
                        ? "text-loss"
                        : "text-muted",
                  )}
                >
                  {avg == null
                    ? "—"
                    : unit === "r"
                      ? formatSignedR(avg)
                      : formatSignedMoney(avg, currency, { compact: true })}
                </span>

                <span className="num text-right text-[14px] text-muted">{row.trades}</span>

                <span className="num hidden text-right text-[14px] text-muted sm:inline">
                  {Math.round(row.winRate * 100)}%
                </span>

                <span
                  className={cn(
                    "num text-right text-[15px] font-semibold",
                    tone === "profit" ? "text-profit" : tone === "loss" ? "text-loss" : "text-muted",
                  )}
                >
                  {unit === "r" ? formatSignedR(net) : formatSignedMoney(net, currency)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

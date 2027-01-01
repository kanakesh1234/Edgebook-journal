"use client";

import type { CSSProperties } from "react";
import { formatPct, formatSignedMoney } from "@/lib/format";
import type { DayTradeSummary } from "@/lib/daily-note";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CalmHorizonIcon } from "./daily-note-icons";
import { IntradayCurve } from "./intraday-curve";

interface ResultScreenProps {
  date: string;
  daySummary: DayTradeSummary;
  currency: CurrencyCode;
  hideBalances: boolean;
}

export function ResultScreen({
  date,
  daySummary,
  currency,
  hideBalances,
}: ResultScreenProps) {
  const hasTrades = daySummary.tradeCount > 0;

  const accentVar =
    !hasTrades || hideBalances
      ? "var(--gold)"
      : daySummary.netPnl > 0
        ? "var(--profit)"
        : daySummary.netPnl < 0
          ? "var(--loss)"
          : "var(--muted)";

  const pnlText = hasTrades
    ? formatSignedMoney(daySummary.netPnl, currency, { masked: hideBalances })
    : "–";

  const pnlTone =
    !hasTrades || hideBalances
      ? "text-ink"
      : daySummary.netPnl > 0
        ? "text-profit"
        : daySummary.netPnl < 0
          ? "text-loss"
          : "text-ink";

  const rText =
    daySummary.totalR !== null
      ? `${daySummary.totalR > 0 ? "+" : ""}${daySummary.totalR}R`
      : "–";

  const rTone =
    daySummary.totalR === null
      ? "text-ink"
      : daySummary.totalR > 0
        ? "text-profit"
        : daySummary.totalR < 0
          ? "text-loss"
          : "text-ink";

  return (
    <div
      className="flex min-h-full flex-col justify-center"
      style={{ "--screen-accent": accentVar } as CSSProperties}
    >
      {!hasTrades ? (
        /* No-trade day state: calm icon + "No trades", centred */
        <div className="flex flex-col items-center justify-center gap-4 py-8 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full border border-line bg-well text-muted">
            <CalmHorizonIcon className="h-8 w-8" />
          </span>
          <p className="text-[26px] font-semibold tracking-[-0.02em] text-ink">No trades</p>
        </div>
      ) : (
        /* Active trading day: Hero P&L -> 1-row hairline-split stats -> real-time Intraday curve */
        <div className="flex flex-col justify-center gap-7">
          {/* Large P&L, centred (64px bold) */}
          <div className="text-center">
            <div
              className={cn(
                "tabular text-[52px] font-bold leading-none tracking-[-0.04em] sm:text-[64px]",
                pnlTone,
              )}
            >
              {pnlText}
            </div>
          </div>

          {/* One row without boxes, split by hairlines */}
          <div className="mx-auto grid w-full max-w-[540px] grid-cols-3 divide-x divide-line-soft">
            <div className="flex flex-col items-center justify-center gap-1 px-3 py-1">
              <span className="text-[15px] font-medium text-muted">Trades</span>
              <span className="tabular text-[22px] font-semibold leading-tight text-ink sm:text-[24px]">
                {daySummary.tradeCount}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center gap-1 px-3 py-1">
              <span className="text-[15px] font-medium text-muted">Win rate</span>
              <span className="tabular text-[22px] font-semibold leading-tight text-ink sm:text-[24px]">
                {daySummary.winRate !== null ? formatPct(daySummary.winRate, 0) : "–"}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center gap-1 px-3 py-1">
              <span className="text-[15px] font-medium text-muted">R</span>
              <span
                className={cn(
                  "tabular text-[22px] font-semibold leading-tight sm:text-[24px]",
                  rTone,
                )}
              >
                {rText}
              </span>
            </div>
          </div>

          {/* Intraday curve */}
          <div className="rounded-[18px] border border-line bg-raised/60 px-4 py-4 sm:px-6 sm:py-5">
            <IntradayCurve
              date={date}
              points={daySummary.curve}
              dayNetPnl={daySummary.netPnl}
              currency={currency}
              hideBalances={hideBalances}
            />
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import type { JournalEntry, TradeDirection } from "@/lib/types";
import { formatSignedMoney, weekdayLong } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { NyTimePicker, formatNy12h } from "./ny-time-picker";

/* ------------------------------------------------------------------ */
/*  Instrument tick & point-value helpers                              */
/* ------------------------------------------------------------------ */

export function normalizeRootInstrument(symbol: string): string {
  const up = symbol.trim().toUpperCase().replace(/^.*:/, "");
  // Strip TradingView continuous suffix (MNQ1! -> MNQ) or CME month/year code (MNQZ26 -> MNQ)
  const stripped = up
    .replace(/1!$/, "")
    .replace(/([A-Z]{2,4})[FGHJKMNQUVXZ]\d{1,2}$/, "$1");
  return stripped || "MNQ";
}

export function getInstrumentTickAndPoint(symbol: string): { tickSize: number; pointValue: number; decimals: number } {
  const root = normalizeRootInstrument(symbol);
  const spec = resolveInstrumentSpec(root);
  const tickSize = spec.tickSize > 0 ? spec.tickSize : 0.25;
  const pointValue = spec.pointValue > 0 ? spec.pointValue : 1;
  const decStr = String(tickSize).split(".")[1];
  const decimals = decStr ? decStr.length : 0;
  return { tickSize, pointValue, decimals };
}

export function stepPriceValue(raw: string, tickSize: number, deltaSteps: number): string {
  const n = Number(raw.trim());
  const base = Number.isFinite(n) && raw.trim() !== "" ? n : 0;
  const next = Math.max(0, base + tickSize * deltaSteps);
  const decStr = String(tickSize).split(".")[1];
  const decimals = decStr ? Math.min(5, decStr.length) : 0;
  const rounded = Number(next.toFixed(decimals));
  return String(rounded);
}

/** Auto-compute gross P&L from direction, entry, exit, qty and instrument point value. */
export function computeAutoPnl(args: {
  direction: TradeDirection | null;
  entryPrice: number | null;
  exitPrice: number | null;
  quantity: number | null;
  instrument: string;
}): number | null {
  const { direction, entryPrice, exitPrice, quantity, instrument } = args;
  if (!direction || entryPrice === null || exitPrice === null || !quantity || quantity <= 0) return null;
  const { pointValue } = getInstrumentTickAndPoint(instrument);
  const pts = direction === "long" ? exitPrice - entryPrice : entryPrice - exitPrice;
  return Math.round(pts * pointValue * quantity * 100) / 100;
}

/* ------------------------------------------------------------------ */
/*  Live Result Hero (Net P&L)                                         */
/* ------------------------------------------------------------------ */

export function LivePnlHero({
  id,
  sym,
  value,
  onChange,
  autoFocus,
  invalid,
  autoPnl,
  isAutoSynced,
  onResetAuto,
  metrics,
}: {
  id: string;
  sym: string;
  value: string;
  onChange: (next: string) => void;
  autoFocus?: boolean;
  invalid?: boolean;
  autoPnl?: number | null;
  isAutoSynced?: boolean;
  onResetAuto?: () => void;
  metrics?: { label: string; value: string; tone?: "profit" | "loss" | "gold" }[];
}) {
  const num = value.trim() === "" ? NaN : Number(value);
  const isPos = Number.isFinite(num) && num > 0;
  const isNeg = Number.isFinite(num) && num < 0;

  return (
    <div
      onClick={() => document.getElementById(id)?.focus()}
      className={cn(
        "relative cursor-text rounded-[22px] border bg-raised px-5 py-6 text-center transition-colors duration-150 focus-within:border-gold/60",
        invalid ? "border-loss/50" : "border-line hover:border-line-strong",
      )}
    >
      <div className="flex items-center justify-center gap-2">
        <label htmlFor={id} className="text-[12px] font-medium uppercase tracking-[0.08em] text-muted">
          Net P&amp;L
        </label>
        {isAutoSynced && autoPnl != null && (
          <span className="rounded-full bg-gold/12 px-2 py-0.5 text-[10.5px] font-semibold text-gold">
            Auto
          </span>
        )}
        {!isAutoSynced && autoPnl != null && onResetAuto && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              haptic.selection();
              onResetAuto();
            }}
            className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:border-gold/50 hover:text-gold"
            title={`Use calculated ${sym}${autoPnl}`}
          >
            Use {autoPnl >= 0 ? "+" : "−"}
            {sym}
            {Math.abs(autoPnl)}
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline justify-center gap-1.5">
        <span className={cn("text-[28px] font-medium", isPos ? "text-profit/80" : isNeg ? "text-loss/80" : "text-faint")}>
          {sym}
        </span>
        <div className="relative inline-flex items-baseline">
          <span
            aria-hidden
            className={cn(
              "pointer-events-none select-none whitespace-pre text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums",
              value === "" ? "text-muted/45" : "invisible",
            )}
          >
            {value || "0.00"}
          </span>
          <input
            id={id}
            autoFocus={autoFocus}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={invalid || undefined}
            className={cn(
              "absolute inset-0 w-full border-0 bg-transparent p-0 text-left text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums !shadow-none !outline-none !ring-0",
              invalid ? "text-loss" : isPos ? "text-profit" : isNeg ? "text-loss" : "text-ink",
            )}
          />
        </div>
      </div>

      {invalid ? (
        <p role="alert" className="mt-2 text-[12px] text-loss">
          Enter a valid number
        </p>
      ) : metrics && metrics.length > 0 ? (
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-line-soft pt-3 text-[12px] tabular-nums">
          {metrics.map((m) => (
            <span key={m.label} className="inline-flex items-center gap-1.5">
              <span className="text-faint">{m.label}</span>
              <span
                className={cn(
                  "font-semibold",
                  m.tone === "profit" ? "text-profit" : m.tone === "loss" ? "text-loss" : m.tone === "gold" ? "text-gold" : "text-ink",
                )}
              >
                {m.value}
              </span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  ExecutionPriceCard — Gold-on-black ticket with tick stepping & NY  */
/* ------------------------------------------------------------------ */

export function ExecutionPriceCard({
  id,
  title,
  tone = "neutral",
  glyph,
  price,
  onPrice,
  onBlur,
  instrument = "MNQ",
  placeholder = "Price",
  foot,
  invalid,
  time,
  onTime,
  timeId,
  timeInvalid,
}: {
  id: string;
  title: string;
  tone?: "gold" | "neutral" | "loss" | "profit";
  glyph: ReactNode;
  price: string;
  onPrice: (v: string) => void;
  onBlur?: () => void;
  instrument?: string;
  placeholder?: string;
  foot?: ReactNode;
  invalid?: boolean;
  time?: string;
  onTime?: (v: string) => void;
  timeId?: string;
  timeInvalid?: boolean;
}) {
  const { tickSize } = getInstrumentTickAndPoint(instrument);

  const badgeTone =
    tone === "gold"
      ? "border-gold/30 bg-gold/12 text-gold"
      : tone === "profit"
        ? "border-profit/25 bg-profit/10 text-profit"
        : tone === "loss"
          ? "border-loss/25 bg-loss/10 text-loss"
          : "border-line-strong bg-overlay text-ink";

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const mult = e.shiftKey ? 4 : 1;
      const delta = (e.key === "ArrowUp" ? 1 : -1) * mult;
      onPrice(stepPriceValue(price, tickSize, delta));
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-[20px] border bg-raised transition-colors duration-150 focus-within:border-gold/60",
        invalid ? "border-loss/55" : "border-line hover:border-line-strong",
      )}
    >
      <div onClick={() => document.getElementById(id)?.focus()} className="cursor-text px-4 pb-3 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-[8px] border", badgeTone)}>
              {glyph}
            </span>
            <label htmlFor={id} className="text-[13.5px] font-medium tracking-[-0.01em] text-ink">
              {title}
            </label>
          </div>
          <span className="text-[10.5px] font-medium tabular-nums text-faint" title={`Arrow keys step by ${tickSize}`}>
            ±{tickSize}
          </span>
        </div>

        <input
          id={id}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          value={price}
          onChange={(e) => onPrice(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          className={cn(
            "mt-3 w-full min-w-0 border-0 bg-transparent p-0 text-[24px] font-semibold tracking-[-0.02em] tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-muted/50 sm:text-[26px]",
            invalid ? "text-loss" : "text-ink",
          )}
        />
        {foot !== undefined && (
          <p className="mt-1 min-h-[16px] text-[12px] leading-4 text-muted tabular-nums">{foot}</p>
        )}
      </div>

      {onTime && timeId && (
        <div className="mt-auto border-t border-line-soft bg-surface/40">
          <NyTimePicker
            id={timeId}
            label={title}
            value={time ?? ""}
            onChange={onTime}
            invalid={timeInvalid}
            preferredSide={tone === "gold" ? "left" : "right"}
          />
        </div>
      )}
    </div>
  );
}

/** Pure gold-on-black section label for Log trade step (zero green checkmarks). */
export function SectionLabel({
  children,
  htmlFor,
  done,
}: {
  children: ReactNode;
  htmlFor?: string;
  done?: boolean;
}) {
  const Tag = htmlFor ? "label" : "p";
  return (
    <Tag
      htmlFor={htmlFor}
      className="flex items-center gap-2 text-[14px] font-medium tracking-[-0.01em] text-muted"
    >
      <span>{children}</span>
      {done && (
        <span className="inline-grid h-4 w-4 place-items-center rounded-full bg-gold/15 text-gold" aria-hidden>
          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.3 5 8.8l4.5-5" />
          </svg>
        </span>
      )}
    </Tag>
  );
}

/* ------------------------------------------------------------------ */
/*  TradeFactsBar — Compact trade summary strip for the Review step    */
/* ------------------------------------------------------------------ */

export function TradeFactsBar({
  entry,
  currency,
  hasChart,
  onAddChart,
  rulesConfirmed,
  rulesTotal,
}: {
  entry: JournalEntry;
  currency: Parameters<typeof formatSignedMoney>[1];
  hasChart: boolean;
  onAddChart?: () => void;
  rulesConfirmed?: number;
  rulesTotal?: number;
}) {
  const dirLabel = entry.direction === "long" ? "Long" : entry.direction === "short" ? "Short" : null;
  const timeRange =
    entry.entryTime && entry.exitTime
      ? `${formatNy12h(entry.entryTime)} – ${formatNy12h(entry.exitTime)} NY`
      : entry.entryTime
        ? `${formatNy12h(entry.entryTime)} NY`
        : null;

  const chips: { k: string; v: string }[] = [];
  if (entry.entryPrice != null && entry.exitPrice != null) {
    chips.push({ k: "Fill", v: `${entry.entryPrice} → ${entry.exitPrice}` });
  } else if (entry.entryPrice != null) {
    chips.push({ k: "Entry", v: String(entry.entryPrice) });
  }
  if (entry.quantity != null) chips.push({ k: "Size", v: `${entry.quantity}` });
  if (entry.holdDuration) chips.push({ k: "Held", v: entry.holdDuration });
  if (timeRange) chips.push({ k: "Time", v: timeRange });
  if (rulesTotal && rulesTotal > 0) {
    chips.push({ k: "Rules", v: `${rulesConfirmed ?? 0}/${rulesTotal}` });
  }

  return (
    <div className="rounded-[20px] border border-line bg-raised px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[12px] font-semibold uppercase tracking-[0.1em] text-gold">
            {weekdayLong(entry.date)}
          </span>
          <span className="text-faint">·</span>
          <span className="text-[14px] font-semibold text-ink">{entry.instrument}</span>
          {dirLabel && (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                entry.direction === "long" ? "bg-profit/12 text-profit" : "bg-loss/12 text-loss",
              )}
            >
              {dirLabel}
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2 tabular-nums">
          <span className={cn("text-[19px] font-semibold tracking-[-0.02em]", entry.pnl > 0 ? "text-profit" : entry.pnl < 0 ? "text-loss" : "text-ink")}>
            {formatSignedMoney(entry.pnl, currency)}
          </span>
          {entry.rr != null && (
            <span className="text-[12.5px] font-medium text-gold">
              {entry.rr > 0 ? "+" : ""}
              {entry.rr}R
            </span>
          )}
        </div>
      </div>

      {(chips.length > 0 || !hasChart) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-line-soft pt-2.5 text-[12px] tabular-nums">
          {chips.map((c) => (
            <span key={c.k} className="inline-flex items-center gap-1">
              <span className="text-faint">{c.k}</span>
              <span className="font-medium text-ink/90">{c.v}</span>
            </span>
          ))}
          <span className={cn("ml-auto inline-flex items-center gap-1 font-medium", hasChart ? "text-muted" : "text-faint")}>
            {hasChart ? "Chart attached" : "No chart"}
            {!hasChart && onAddChart && (
              <button type="button" onClick={onAddChart} className="ml-1 text-gold hover:underline">
                Add
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

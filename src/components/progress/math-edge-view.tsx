"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Challenge, JournalEntry } from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { loadBacktestSession, type PersistedSession } from "@/lib/backtesting/persistence";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { computeEdgeScore } from "@/lib/edge-score";
import { EdgeScoreMiniPill } from "@/components/analytics/edge-score-card";
import type { ProgressTabId } from "@/components/progress/insight-banner";
import {
  adaptJournalEntryToMathEdge,
  adaptSimTradeToMathEdge,
  buildMathEdgeReport,
  DECISION_TYPE_META,
  type MathEdgeReport,
  type MathEdgeTrade,
} from "@/lib/math-edge";

export type MathEdgeSection = "score" | "risk";

/* ------------------------------------------------------------------ */
/*  Formatting Helpers (never round probabilities to 100%, missing =   */
/*  "unknown", never 0)                                               */
/* ------------------------------------------------------------------ */

function fmtR(v: number | null | undefined, signed = true, fallback = "unknown"): string {
  if (v == null || !Number.isFinite(v)) return fallback;
  const sign = signed && v > 0 ? "+" : "";
  return `${sign}${v.toFixed(2)}R`;
}

/** Never rounds any statistical probability to 100% (caps at ">99.9%"). */
function fmtProb(v: number | null | undefined, digits = 1, fallback = "unknown"): string {
  if (v == null || !Number.isFinite(v)) return fallback;
  if (v >= 0.999) return ">99.9%";
  if (v > 0 && v < 0.001) return "<0.1%";
  const pct = v * 100;
  const fixed = pct.toFixed(digits);
  if (Number(fixed) >= 100) return ">99.9%";
  return `${fixed}%`;
}

function fmtNum(v: number | null | undefined, digits = 2, fallback = "unknown"): string {
  if (v == null || !Number.isFinite(v)) {
    if (v === Infinity) return "∞";
    return fallback;
  }
  return v.toFixed(digits);
}

function fmtDollars(v: number | null | undefined, fallback = "unknown"): string {
  if (v == null || !Number.isFinite(v)) return fallback;
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

function fmtDur(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
}

/* ------------------------------------------------------------------ */
/*  Minimal Icon Badges & Cards (Gold Border + Lift Hover Only)        */
/* ------------------------------------------------------------------ */

type BadgeTone = "gold" | "teal" | "blue" | "violet" | "rose";

const TONE_CLASSES: Record<BadgeTone, string> = {
  gold: "bg-amber-500/14 text-amber-800 border-amber-600/30 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/25",
  teal: "bg-emerald-600/12 text-emerald-800 border-emerald-600/30 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/25",
  blue: "bg-sky-600/12 text-sky-800 border-sky-600/30 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-500/25",
  violet: "bg-violet-600/12 text-violet-800 border-violet-600/30 dark:bg-violet-500/15 dark:text-violet-400 dark:border-violet-500/25",
  rose: "bg-rose-600/12 text-rose-800 border-rose-600/30 dark:bg-rose-500/15 dark:text-rose-400 dark:border-rose-500/25",
};

const RING_STROKE_BY_COLOR: Record<string, string> = {
  "var(--gold)": "stroke-[#a87d28] dark:stroke-[var(--gold)]",
  "#34d399": "stroke-emerald-600 dark:stroke-[#34d399]",
  "#fb7185": "stroke-rose-600 dark:stroke-[#fb7185]",
  "#38bdf8": "stroke-sky-600 dark:stroke-[#38bdf8]",
  "#a78bfa": "stroke-violet-600 dark:stroke-[#a78bfa]",
};

function IconBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-grid h-7 w-7 shrink-0 place-items-center rounded-full border",
        TONE_CLASSES[tone],
      )}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

function Glyph({ name }: { name: "shield" | "spark" | "pulse" | "flame" | "target" | "clock" | "grid" | "scale" | "dollar" | "layers" }) {
  const cls = "h-3.5 w-3.5";
  switch (name) {
    case "shield":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3z" />
        </svg>
      );
    case "spark":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3z" />
        </svg>
      );
    case "pulse":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M3 12h4l3-7 4 14 3-7h4" />
        </svg>
      );
    case "flame":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 3c2 3 6 5.5 6 10a6 6 0 11-12 0c0-2.8 1.5-5.3 3.5-7 .2 2 1.2 3 2.5 3.5V3z" />
        </svg>
      );
    case "target":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case "clock":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v4l3 2" />
        </svg>
      );
    case "grid":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <rect x="14" y="14" width="6" height="6" rx="1" />
        </svg>
      );
    case "scale":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 4v16M5 8h14M7 8l-3 6h6l-3-6zM17 8l-3 6h6l-3-6z" />
        </svg>
      );
    case "dollar":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 3v18M16 7.5c0-1.7-1.8-3-4-3s-4 1.3-4 3 1.8 2.5 4 3 4 1.3 4 3-1.8 3-4 3-4-1.3-4-3" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cls}>
          <path d="M12 4l8 4-8 4-8-4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />
        </svg>
      );
  }
}

/** Single crisp gold border glow on hover for leaf pills, inset tiles, and map cells across Score & Risk. */
const PILL_GLOW =
  "me-pill transition-all duration-200 hover:border-amber-600/80 hover:shadow-[0_0_12px_-1px_rgba(183,142,62,0.36)] dark:hover:border-gold/85 dark:hover:shadow-[0_0_14px_-1px_rgba(216,179,106,0.34)]";

/** Pure card: gold border + glow + lift on hover ONLY when not hovering an inner pill/tile (prevents double border glow). */
function EdgeCard({
  children,
  className,
  goldFrame = false,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  goldFrame?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "relative flex flex-col rounded-2xl border p-4 sm:p-5 transition-all duration-200 [&:hover:not(:has(.me-pill:hover))]:-translate-y-0.5",
        onClick && "cursor-pointer",
        goldFrame
          ? "border-amber-700/30 bg-[linear-gradient(135deg,#fcf6e8_0%,#ffffff_58%,#faf2e2_100%)] shadow-[0_10px_28px_-14px_rgba(120,86,24,0.18)] [&:hover:not(:has(.me-pill:hover))]:border-amber-600/80 [&:hover:not(:has(.me-pill:hover))]:shadow-[0_12px_28px_-12px_rgba(183,142,62,0.32)] dark:border-gold/45 dark:bg-[linear-gradient(145deg,color-mix(in_srgb,var(--gold)_10%,var(--surface))_0%,var(--surface)_65%)] dark:shadow-[0_12px_36px_-18px_rgba(229,169,60,0.28)] dark:[&:hover:not(:has(.me-pill:hover))]:border-gold/90 dark:[&:hover:not(:has(.me-pill:hover))]:shadow-[0_0_22px_-6px_rgba(216,179,106,0.34)]"
          : "border-[#dfd8ca] bg-white shadow-[0_2px_10px_-4px_rgba(48,40,24,0.08)] [&:hover:not(:has(.me-pill:hover))]:border-amber-600/80 [&:hover:not(:has(.me-pill:hover))]:shadow-[0_12px_28px_-12px_rgba(183,142,62,0.28)] dark:border-line dark:bg-[var(--surface)] dark:shadow-none dark:[&:hover:not(:has(.me-pill:hover))]:border-gold/85 dark:[&:hover:not(:has(.me-pill:hover))]:shadow-[0_0_20px_-6px_rgba(216,179,106,0.30)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

function RingGauge({
  value,
  max = 100,
  size = 112,
  stroke = 9,
  color = "var(--gold)",
  label,
  sublabel,
  compact = false,
}: {
  value: number | null;
  max?: number;
  size?: number;
  stroke?: number;
  color?: string;
  label: string;
  sublabel?: string;
  compact?: boolean;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = value == null || max <= 0 ? 0 : Math.max(0, Math.min(1, value / max));
  const offset = c * (1 - pct);
  const strokeClass = RING_STROKE_BY_COLOR[color];

  return (
    <div className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-stone-200 dark:stroke-[var(--line)] dark:opacity-45"
        />
        {value != null && pct > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={strokeClass ? undefined : color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={cn("transition-all duration-500", strokeClass)}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className={cn(
            "tabular-nums font-semibold tracking-[-0.03em] text-ink leading-none",
            compact ? (label.length >= 5 ? "text-[10px]" : "text-[12.5px]") : "text-[22px]",
          )}
        >
          {label}
        </span>
        {sublabel && (
          <span
            className={cn(
              "mt-0.5 font-medium uppercase tracking-[0.06em] text-muted",
              compact ? "text-[8.5px]" : "text-[10px]",
            )}
          >
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}

/** Standard minimal card: Icon + 1–3 word title + one number + one visual. */
function StatRingCard({
  title,
  value,
  valueTone = "ink",
  tone,
  icon,
  ringValue,
  ringMax,
  ringLabel,
  ringColor,
  onClick,
}: {
  title: string;
  value: string;
  valueTone?: "profit" | "loss" | "gold" | "ink";
  tone: BadgeTone;
  icon: Parameters<typeof Glyph>[0]["name"];
  ringValue: number | null;
  ringMax: number;
  ringLabel: string;
  ringColor: string;
  onClick?: () => void;
}) {
  return (
    <EdgeCard onClick={onClick}>
      <div className="flex items-center gap-2">
        <IconBadge tone={tone}>
          <Glyph name={icon} />
        </IconBadge>
        <p className="truncate text-[12.5px] font-medium text-muted">{title}</p>
      </div>
      <div className="mt-3.5 flex items-center justify-between gap-3">
        <p
          className={cn(
            "truncate tabular-nums font-semibold tracking-[-0.025em]",
            value.length >= 10 ? "text-[17px]" : "text-[22px]",
            valueTone === "profit"
              ? "text-profit"
              : valueTone === "loss"
                ? "text-loss"
                : valueTone === "gold"
                  ? "text-gold"
                  : "text-ink",
          )}
        >
          {value}
        </p>
        <RingGauge
          value={ringValue}
          max={ringMax}
          size={48}
          stroke={4.5}
          color={ringColor}
          compact
          label={ringLabel}
        />
      </div>
    </EdgeCard>
  );
}

function LockedLineCard({
  title,
  message,
  progressCount,
  progressTarget,
}: {
  title: string;
  message: string;
  progressCount?: number;
  progressTarget?: number;
}) {
  return (
    <div className={cn("flex items-center gap-4 rounded-2xl border border-[#dfd8ca] bg-white px-5 py-4 shadow-[0_2px_10px_-4px_rgba(48,40,24,0.06)] hover:-translate-y-0.5 dark:border-line/80 dark:bg-[var(--surface)]/75 dark:shadow-none", PILL_GLOW)}>
      {progressCount != null && progressTarget != null && (
        <RingGauge
          value={progressCount}
          max={progressTarget}
          size={48}
          stroke={4.5}
          compact
          label={`${progressCount}/${progressTarget}`}
        />
      )}
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-[12.5px] text-muted">{message}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Visuals: Decision Donut, Bell Curve, Equity Fan, Sparkline, Tiles  */
/* ------------------------------------------------------------------ */

function DecisionDonut({
  items,
}: {
  items: MathEdgeReport["decisionEdge"]["byType"];
}) {
  const active = items.filter((d) => d.timesUsed > 0);
  const total = active.reduce((s, d) => s + d.timesUsed, 0);
  const size = 148;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;

  if (total === 0) {
    return (
      <div className="flex items-center justify-center py-4">
        <RingGauge value={null} size={104} stroke={8} label="0" sublabel="Moves" />
      </div>
    );
  }

  let acc = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-5 sm:justify-start">
      <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} opacity={0.35} />
          {active.map((d) => {
            const frac = d.timesUsed / total;
            const dash = frac * circ;
            const offset = -acc * circ;
            acc += frac;
            return (
              <circle
                key={d.type}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={stroke}
                strokeDasharray={`${Math.max(0, dash - 2)} ${circ}`}
                strokeDashoffset={offset}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="tabular-nums text-[22px] font-semibold text-ink">{total}</span>
          <span className="text-[10px] uppercase tracking-[0.06em] text-muted">Moves</span>
        </div>
      </div>

      <div className="grid min-w-[165px] flex-1 grid-cols-1 gap-1.5">
        {active.map((d) => (
          <div key={d.type} className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="flex items-center gap-2 truncate text-ink">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
              <span className="truncate">{d.shortLabel}</span>
            </span>
            <span className="tabular-nums text-muted">
              {d.timesUsed}
              {d.netEffectR != null && (
                <span className={cn("ml-1.5 font-medium", d.netEffectR >= 0 ? "text-profit" : "text-loss")}>
                  {fmtR(d.netEffectR)}
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function BellCurveChart({
  histogram,
  expectancy,
  median,
  avgWinR,
  avgLossR,
  totalTrades,
}: {
  histogram: MathEdgeReport["distribution"]["histogram"];
  expectancy: number | null;
  median: number | null;
  avgWinR: number | null;
  avgLossR: number | null;
  totalTrades: number;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (histogram.length === 0) {
    return <p className="py-8 text-center text-[13px] text-muted">unknown</p>;
  }
  const w = 520;
  const h = 196;
  const padL = 32;
  const padR = 16;
  const padT = 28;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const baseY = padT + innerH;

  const maxCount = Math.max(1, ...histogram.map((b) => Math.max(b.count, b.normalDensity)));
  const stepSize =
    histogram.length > 1 ? Math.abs(histogram[1].binCenter - histogram[0].binCenter) : 0.5;
  const minX = histogram[0].binCenter - stepSize * 0.6;
  const maxX = histogram[histogram.length - 1].binCenter + stepSize * 0.6;
  const spanX = Math.max(0.5, maxX - minX);
  const xOf = (val: number) => padL + ((val - minX) / spanX) * innerW;
  const yOf = (val: number) => padT + innerH - (val / maxCount) * innerH;
  const barW = Math.max(8, Math.min(26, (innerW / histogram.length) * 0.72));

  // Smooth quadratic spline for the gold bell curve
  const pts = histogram.map((b) => ({ x: xOf(b.binCenter), y: yOf(b.normalDensity) }));
  const curvePath = pts.reduce((acc, p, i) => {
    if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    const prev = pts[i - 1];
    const cx = ((prev.x + p.x) / 2).toFixed(1);
    const cy = ((prev.y + p.y) / 2).toFixed(1);
    if (i === pts.length - 1) {
      return `${acc} Q${prev.x.toFixed(1)},${prev.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }
    return `${acc} Q${prev.x.toFixed(1)},${prev.y.toFixed(1)} ${cx},${cy}`;
  }, "");

  // Integer R ticks across range (always include 0R when in view)
  const xTicks: number[] = [];
  const startInt = Math.ceil(minX);
  const endInt = Math.floor(maxX);
  const tickStep = endInt - startInt > 7 ? 2 : 1;
  for (let v = startInt; v <= endInt; v += tickStep) {
    xTicks.push(v);
  }
  if (minX < 0 && maxX > 0 && !xTicks.includes(0)) xTicks.push(0);
  xTicks.sort((a, b) => a - b);

  const yTicks = Array.from(new Set([0, Math.round(maxCount / 2), Math.ceil(maxCount)]));
  const hoveredBin = hoveredIdx != null ? histogram[hoveredIdx] : null;
  const hoveredPct =
    hoveredBin && totalTrades > 0 ? ((hoveredBin.count / totalTrades) * 100).toFixed(1) : null;

  const avgX = expectancy != null ? Math.max(padL + 36, Math.min(w - padR - 36, xOf(expectancy))) : null;

  return (
    <div className="space-y-3">
      {/* 3-stat quick summary strip — instant intuition */}
      <div className="grid grid-cols-3 gap-2.5 tabular-nums">
        <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 px-3 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
          <p className="text-[10.5px] text-muted">Avg loss</p>
          <p className="mt-0.5 text-[15px] font-semibold text-loss">
            {avgLossR != null ? fmtR(-Math.abs(avgLossR), true, "—") : "—"}
          </p>
        </div>
        <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 px-3 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
          <p className="text-[10.5px] text-muted">Average</p>
          <p className="mt-0.5 text-[15px] font-semibold text-gold">{fmtR(expectancy, true, "—")}</p>
        </div>
        <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 px-3 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
          <p className="text-[10.5px] text-muted">Avg win</p>
          <p className="mt-0.5 text-[15px] font-semibold text-profit">{fmtR(avgWinR, true, "—")}</p>
        </div>
      </div>

      {/* Legend + interactive hover readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3 text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--loss)]" />
            <span>Losses</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--profit)]" />
            <span>Wins</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-3 rounded-full bg-[var(--gold)]" />
            <span>Avg</span>
          </span>
        </div>

        {hoveredBin ? (
          <div className="flex items-center gap-2 rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-2.5 py-0.5 tabular-nums text-[11px] font-medium text-ink dark:border-line dark:bg-[var(--raised)]">
            <span>
              {fmtR(hoveredBin.binCenter - stepSize / 2, true, "0")}..{fmtR(hoveredBin.binCenter + stepSize / 2, true, "0")}
            </span>
            <span className="opacity-40">·</span>
            <span className={cn("font-semibold", hoveredBin.binCenter >= 0 ? "text-profit" : "text-loss")}>
              {hoveredBin.count} {hoveredBin.count === 1 ? "trade" : "trades"}
            </span>
            {hoveredPct != null && <span className="text-muted">({hoveredPct}%)</span>}
          </div>
        ) : (
          <span className="tabular-nums text-[11px] text-muted">
            Median <strong className="font-semibold text-ink">{fmtR(median, true, "—")}</strong>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-[188px] w-full overflow-visible select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id="spreadLossGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--loss)" stopOpacity="0.88" />
            <stop offset="100%" stopColor="var(--loss)" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id="spreadWinGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--profit)" stopOpacity="0.88" />
            <stop offset="100%" stopColor="var(--profit)" stopOpacity="0.22" />
          </linearGradient>
          <filter id="spreadGlow" x="-15%" y="-20%" width="130%" height="140%">
            <feGaussianBlur stdDeviation="1.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Horizontal count gridlines */}
        {yTicks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeDasharray={tick === 0 ? undefined : "2 4"}
                strokeWidth={tick === 0 ? 1 : 0.8}
                opacity={tick === 0 ? 0.85 : 0.55}
              />
              <text
                x={padL - 7}
                y={y + 3.5}
                textAnchor="end"
                fontSize="9.5"
                fill="var(--muted)"
                className="tabular-nums"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* 0R Breakeven divider */}
        {minX < 0 && maxX > 0 && (
          <line
            x1={xOf(0)}
            x2={xOf(0)}
            y1={padT}
            y2={baseY}
            stroke="var(--line-strong)"
            strokeDasharray="3 3"
            strokeWidth={1.15}
            opacity={0.85}
          />
        )}

        {/* Gradient histogram bars with interactive hover */}
        {histogram.map((b, idx) => {
          const bx = xOf(b.binCenter) - barW / 2;
          const by = yOf(b.count);
          const bh = Math.max(0, baseY - by);
          const isWin = b.binCenter >= 0;
          const isHovered = hoveredIdx === idx;
          const dimmed = hoveredIdx != null && !isHovered;
          return (
            <g
              key={idx}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <rect x={bx - 2} y={padT} width={barW + 4} height={innerH} fill="transparent" />
              {bh > 0 && (
                <>
                  <rect
                    x={bx}
                    y={by}
                    width={barW}
                    height={bh}
                    rx={4}
                    fill={isWin ? "url(#spreadWinGrad)" : "url(#spreadLossGrad)"}
                    stroke={isHovered ? "var(--gold)" : isWin ? "var(--profit)" : "var(--loss)"}
                    strokeOpacity={isHovered ? 0.95 : 0.35}
                    strokeWidth={isHovered ? 1.4 : 0.75}
                    opacity={dimmed ? 0.45 : 1}
                    className="transition-opacity duration-150"
                  />
                  {isHovered && b.count > 0 && (
                    <text
                      x={xOf(b.binCenter)}
                      y={Math.max(padT + 9, by - 5)}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="600"
                      fill="var(--ink)"
                      className="tabular-nums"
                    >
                      {b.count}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}

        {/* Smooth glowing bell curve */}
        <path
          d={curvePath}
          fill="none"
          stroke="var(--gold)"
          strokeWidth={2.2}
          strokeLinecap="round"
          filter="url(#spreadGlow)"
          opacity={0.92}
          className="pointer-events-none"
        />

        {/* Gold Average vertical line + labeled pill */}
        {expectancy != null && avgX != null && (
          <g className="pointer-events-none">
            <line
              x1={xOf(expectancy)}
              x2={xOf(expectancy)}
              y1={padT - 2}
              y2={baseY}
              stroke="var(--gold)"
              strokeWidth={1.7}
              opacity={0.9}
            />
            <circle cx={xOf(expectancy)} cy={padT - 2} r={2.8} fill="var(--gold)" />
            <g transform={`translate(${avgX - 34}, 2)`}>
              <rect
                x={0}
                y={0}
                width={68}
                height={18}
                rx={9}
                fill="var(--gold-strong)"
                opacity={0.18}
                stroke="var(--gold)"
                strokeOpacity={0.55}
                strokeWidth={0.9}
              />
              <text
                x={34}
                y={12.5}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--gold)"
                className="tabular-nums"
              >
                Avg {fmtR(expectancy, true, "—")}
              </text>
            </g>
          </g>
        )}

        {/* X-axis R ticks */}
        {xTicks.map((tick) => (
          <text
            key={tick}
            x={xOf(tick)}
            y={h - 6}
            textAnchor="middle"
            fontSize="10"
            fontWeight={tick === 0 ? "600" : "400"}
            fill={tick === 0 ? "var(--ink)" : "var(--muted)"}
            className="tabular-nums"
          >
            {tick > 0 ? `+${tick}R` : `${tick}R`}
          </text>
        ))}
      </svg>
    </div>
  );
}

function EquityFanChart({
  fan,
  firmDrawdownR,
}: {
  fan: MathEdgeReport["risk"]["monteCarloFan"];
  firmDrawdownR: number | null;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (fan.length < 2) {
    return <p className="py-8 text-center text-[13px] text-muted">unknown</p>;
  }
  const w = 520;
  const h = 212;
  const padL = 44;
  const padR = 62;
  const padT = 18;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxIdx = fan[fan.length - 1].tradeIdx || 1;
  const allY = fan.flatMap((p) => [p.p5, p.p95, 0]);
  if (firmDrawdownR != null) allY.push(-firmDrawdownR);
  const rawMinY = Math.min(...allY);
  const rawMaxY = Math.max(...allY, 1);
  const padRange = Math.max(2, (rawMaxY - rawMinY) * 0.08);
  const minY = rawMinY - padRange;
  const maxY = rawMaxY + padRange;
  const spanY = Math.max(1, maxY - minY);

  const xOf = (idx: number) => padL + (idx / maxIdx) * innerW;
  const yOf = (val: number) => padT + innerH - ((val - minY) / spanY) * innerH;

  const bandPath = (loKey: "p5" | "p25", hiKey: "p95" | "p75") => {
    const top = fan
      .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.tradeIdx).toFixed(1)},${yOf(p[hiKey]).toFixed(1)}`)
      .join(" ");
    const bot = fan
      .slice()
      .reverse()
      .map((p) => `L${xOf(p.tradeIdx).toFixed(1)},${yOf(p[loKey]).toFixed(1)}`)
      .join(" ");
    return `${top} ${bot} Z`;
  };
  const linePath = (key: "p50" | "p95" | "p5") =>
    fan
      .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.tradeIdx).toFixed(1)},${yOf(p[key]).toFixed(1)}`)
      .join(" ");

  const last = fan[fan.length - 1];
  const activePoint = hoverIdx != null ? fan[Math.min(fan.length - 1, Math.max(0, hoverIdx))] : null;

  const yTicks = Array.from(
    new Set(
      [
        Math.round(rawMaxY),
        Math.round(rawMaxY / 2),
        0,
        firmDrawdownR != null ? -Math.round(firmDrawdownR) : Math.round(rawMinY),
      ].filter((v) => v >= minY && v <= maxY),
    ),
  ).sort((a, b) => b - a);

  const midTrade = Math.round(maxIdx / 2);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2.5px] w-3.5 rounded-full bg-[#a87d28] dark:bg-[var(--gold)]" />
            <span>Median</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#b8892e]/35 dark:bg-[var(--gold)]/35" />
            <span>25–75%</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#b8892e]/16 dark:bg-[var(--gold)]/16" />
            <span>5–95%</span>
          </span>
          {firmDrawdownR != null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t border-dashed border-rose-600 dark:border-rose-400" />
              <span>DD limit</span>
            </span>
          )}
        </div>

        {activePoint ? (
          <div className="flex items-center gap-2 rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-2.5 py-0.5 tabular-nums text-[11px] font-medium text-ink dark:border-line dark:bg-[var(--raised)]">
            <span className="text-muted">#{activePoint.tradeIdx}</span>
            <span className="font-semibold text-gold">{fmtR(activePoint.p50)}</span>
            <span className="text-muted">
              ({fmtR(activePoint.p25)}..{fmtR(activePoint.p75)})
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 tabular-nums text-[11px] text-muted">
            <span>Best 5%: <strong className="font-semibold text-ink">{fmtR(last.p95)}</strong></span>
            <span className="opacity-40">·</span>
            <span>Worst 5%: <strong className="font-semibold text-ink">{fmtR(last.p5)}</strong></span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-[206px] w-full overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * w;
          const frac = Math.max(0, Math.min(1, (relX - padL) / innerW));
          setHoverIdx(Math.round(frac * (fan.length - 1)));
        }}
      >
        <defs>
          <linearGradient id="eqOuterGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--gold-strong)" stopOpacity="0.07" />
            <stop offset="100%" stopColor="var(--gold-strong)" stopOpacity="0.20" />
          </linearGradient>
          <linearGradient id="eqInnerGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--gold-strong)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--gold-strong)" stopOpacity="0.38" />
          </linearGradient>
          <linearGradient id="eqDdZone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--loss)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--loss)" stopOpacity="0.02" />
          </linearGradient>
          <filter id="eqGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {yTicks.map((tick) => {
          const y = yOf(tick);
          const isZero = tick === 0;
          return (
            <g key={tick}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke={isZero ? "var(--line-strong)" : "var(--line)"}
                strokeDasharray={isZero ? "4 3" : "2 4"}
                strokeWidth={isZero ? 1.1 : 0.8}
                opacity={isZero ? 0.85 : 0.65}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--muted)"
                className="tabular-nums"
              >
                {tick > 0 ? `+${tick}R` : `${tick}R`}
              </text>
            </g>
          );
        })}

        {firmDrawdownR != null && (
          <g>
            <rect
              x={padL}
              y={yOf(-firmDrawdownR)}
              width={innerW}
              height={Math.max(0, padT + innerH - yOf(-firmDrawdownR))}
              fill="url(#eqDdZone)"
              rx={4}
            />
            <line
              x1={padL}
              x2={w - padR}
              y1={yOf(-firmDrawdownR)}
              y2={yOf(-firmDrawdownR)}
              stroke="var(--loss)"
              strokeDasharray="4 3"
              strokeWidth={1.25}
              opacity={0.85}
            />
            <text
              x={w - padR + 6}
              y={yOf(-firmDrawdownR) + 3.5}
              fontSize="9.5"
              fontWeight="600"
              fill="var(--loss)"
              className="tabular-nums"
            >
              -{firmDrawdownR.toFixed(0)}R
            </text>
          </g>
        )}

        <path d={bandPath("p5", "p95")} fill="url(#eqOuterGrad)" />
        <path d={linePath("p95")} fill="none" stroke="var(--gold)" strokeWidth={0.95} opacity={0.44} />
        <path d={linePath("p5")} fill="none" stroke="var(--gold)" strokeWidth={0.95} opacity={0.36} />

        <path d={bandPath("p25", "p75")} fill="url(#eqInnerGrad)" />

        <path
          d={linePath("p50")}
          fill="none"
          stroke="var(--gold)"
          strokeWidth={2.5}
          strokeLinecap="round"
          filter="url(#eqGlow)"
        />

        <circle cx={xOf(last.tradeIdx)} cy={yOf(last.p50)} r={6.5} fill="var(--gold)" opacity={0.22} />
        <circle cx={xOf(last.tradeIdx)} cy={yOf(last.p50)} r={3.2} fill="var(--gold)" />
        <g transform={`translate(${w - padR + 6}, ${yOf(last.p50) - 9})`}>
          <rect
            x={0}
            y={0}
            width={52}
            height={18}
            rx={9}
            fill="var(--gold-strong)"
            opacity={0.18}
            stroke="var(--gold)"
            strokeOpacity={0.55}
            strokeWidth={0.9}
          />
          <text
            x={26}
            y={12.5}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="600"
            fill="var(--gold)"
            className="tabular-nums"
          >
            {fmtR(last.p50)}
          </text>
        </g>

        {Math.abs(yOf(last.p95) - yOf(last.p50)) > 16 && (
          <text
            x={w - padR + 8}
            y={yOf(last.p95) + 3.5}
            fontSize="9.5"
            fill="var(--muted)"
            className="tabular-nums"
          >
            {fmtR(last.p95)}
          </text>
        )}
        {Math.abs(yOf(last.p5) - yOf(last.p50)) > 16 && (
          <text
            x={w - padR + 8}
            y={yOf(last.p5) + 3.5}
            fontSize="9.5"
            fill="var(--muted)"
            className="tabular-nums"
          >
            {fmtR(last.p5)}
          </text>
        )}

        {activePoint && (
          <g>
            <line
              x1={xOf(activePoint.tradeIdx)}
              x2={xOf(activePoint.tradeIdx)}
              y1={padT}
              y2={padT + innerH}
              stroke="var(--gold)"
              strokeDasharray="2 3"
              strokeWidth={1}
              opacity={0.75}
            />
            <circle
              cx={xOf(activePoint.tradeIdx)}
              cy={yOf(activePoint.p50)}
              r={4.2}
              fill="var(--surface)"
              stroke="var(--gold)"
              strokeWidth={2.2}
            />
          </g>
        )}

        <text x={padL} y={h - 5} fontSize="10" fill="var(--muted)" className="tabular-nums">
          0
        </text>
        <text x={xOf(midTrade)} y={h - 5} textAnchor="middle" fontSize="10" fill="var(--muted)" className="tabular-nums">
          {midTrade}
        </text>
        <text x={w - padR} y={h - 5} textAnchor="end" fontSize="10" fill="var(--muted)" className="tabular-nums">
          {maxIdx} trades
        </text>
      </svg>
    </div>
  );
}

function RollingSparkline({
  points,
}: {
  points: MathEdgeReport["robustness"]["rolling30"];
}) {
  if (points.length < 2) {
    return <p className="py-5 text-center text-[12px] text-muted">30+ trades needed</p>;
  }
  const w = 360;
  const h = 104;
  const padX = 14;
  const padY = 14;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;
  const ys = points.map((p) => p.expectancy);
  const minY = Math.min(...ys, 0);
  const maxY = Math.max(...ys, 0.2);
  const spanY = Math.max(0.2, maxY - minY);
  const xOf = (i: number) => padX + (i / (points.length - 1)) * innerW;
  const yOf = (v: number) => padY + innerH - ((v - minY) / spanY) * innerH;
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.expectancy).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[110px] w-full overflow-visible">
      <line x1={padX} x2={w - padX} y1={yOf(0)} y2={yOf(0)} stroke="var(--line-strong)" strokeDasharray="3 3" />
      <path d={d} fill="none" stroke="var(--gold)" strokeWidth={2.2} strokeLinecap="round" />
      <text x={w - padX} y={padY - 3} textAnchor="end" fontSize="10" fill="var(--gold)">
        {fmtR(points[points.length - 1].expectancy)}
      </text>
    </svg>
  );
}

const TIME_ORDER = ["Pre-NY", "NY Open", "NY Mid", "NY PM", "After", "Unknown"];

/** Setup Map: setup rows × time columns, Long/Short switch, colored by shrunk expectancy. <20 faded, no star. */
function SetupTileMap({
  cells,
}: {
  cells: MathEdgeReport["matrices"]["setupTimeSide"];
}) {
  const [side, setSide] = useState<"long" | "short">("long");
  const sideCells = useMemo(() => cells.filter((c) => c.side === side), [cells, side]);

  const setups = useMemo(() => {
    const names = Array.from(new Set(cells.map((c) => c.setup)));
    return names.sort((a, b) => {
      const aMax = Math.max(-99, ...cells.filter((c) => c.setup === a).map((c) => c.shrunkExpectancy));
      const bMax = Math.max(-99, ...cells.filter((c) => c.setup === b).map((c) => c.shrunkExpectancy));
      return bMax - aMax;
    });
  }, [cells]);

  const timeCols = useMemo(() => {
    const present = new Set(cells.map((c) => c.timeBucket));
    return TIME_ORDER.filter((t) => present.has(t));
  }, [cells]);

  const cellLookup = useMemo(() => {
    const map = new Map<string, MathEdgeReport["matrices"]["setupTimeSide"][number]>();
    for (const c of sideCells) map.set(`${c.setup}|${c.timeBucket}`, c);
    return map;
  }, [sideCells]);

  return (
    <EdgeCard className="lg:col-span-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <IconBadge tone="gold">
            <Glyph name="grid" />
          </IconBadge>
          <p className="text-[14px] font-semibold text-ink">Setup map</p>
        </div>

        <div className="inline-flex rounded-full border border-[#dfd8ca] bg-[#f6f2e8] p-0.5 dark:border-line dark:bg-[var(--raised)]">
          <button
            type="button"
            onClick={() => setSide("long")}
            className={cn(
              "rounded-full border border-transparent px-3 py-1 text-[11.5px] font-medium", PILL_GLOW,
              side === "long"
                ? "bg-emerald-600/15 text-emerald-800 font-semibold dark:bg-emerald-500/20 dark:text-emerald-400"
                : "text-muted hover:text-ink",
            )}
          >
            Long
          </button>
          <button
            type="button"
            onClick={() => setSide("short")}
            className={cn(
              "rounded-full border border-transparent px-3 py-1 text-[11.5px] font-medium", PILL_GLOW,
              side === "short"
                ? "bg-rose-600/15 text-rose-800 font-semibold dark:bg-rose-500/20 dark:text-rose-400"
                : "text-muted hover:text-ink",
            )}
          >
            Short
          </button>
        </div>
      </div>

      <div className="mt-3.5 overflow-x-auto">
        <table className="w-full border-separate border-spacing-1.5 text-[11.5px] tabular-nums">
          <thead>
            <tr>
              <th className="py-1 text-left font-medium text-muted">Setup</th>
              {timeCols.map((tb) => (
                <th key={tb} className="py-1 text-center font-medium text-muted">
                  {tb}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {setups.map((setup) => (
              <tr key={setup}>
                <td className="max-w-[130px] truncate pr-2 font-medium text-ink">{setup}</td>
                {timeCols.map((tb) => {
                  const cell = cellLookup.get(`${setup}|${tb}`);
                  if (!cell) {
                    return (
                      <td
                        key={tb}
                        className={cn("rounded-xl border border-dashed border-stone-300/90 bg-stone-100/60 px-2 py-2.5 text-center text-stone-400 dark:border-line/50 dark:bg-transparent dark:text-muted/40", PILL_GLOW)}
                      >
                        —
                      </td>
                    );
                  }
                  const v = cell.shrunkExpectancy;
                  const toneCls =
                    v > 0.08
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-600/30 dark:bg-emerald-500/18 dark:text-emerald-400 dark:border-emerald-500/35"
                      : v < -0.08
                        ? "bg-rose-50 text-rose-800 border border-rose-600/30 dark:bg-rose-500/18 dark:text-rose-400 dark:border-rose-500/35"
                        : "bg-amber-50 text-amber-800 border border-amber-600/30 dark:bg-amber-500/12 dark:text-amber-300 dark:border-amber-500/25";
                  return (
                    <td
                      key={tb}
                      className={cn(
                        "rounded-xl px-2 py-2 text-center",
                        PILL_GLOW,
                        toneCls,
                        cell.lowSample && "opacity-70 hover:opacity-100 dark:opacity-45 dark:hover:opacity-100",
                      )}
                    >
                      <div className="flex items-center justify-center gap-1 font-semibold">
                        <span>{fmtR(v)}</span>
                        {!cell.lowSample && cell.significant && (
                          <span className="text-gold" aria-label="Strong setup">
                            ★
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] opacity-80">n={cell.n}</div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </EdgeCard>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Math Edge View                                                */
/* ------------------------------------------------------------------ */

export function MathEdgeView({
  section = "score",
  entries,
  replaySessions,
  activeChallenge,
  isSamplePreview = false,
  onNavigateSection,
}: {
  section?: MathEdgeSection;
  entries: JournalEntry[];
  replaySessions: BacktestSessionSummary[];
  activeChallenge?: Challenge | null;
  isSamplePreview?: boolean;
  onNavigateSection?: (tab: ProgressTabId) => void;
}) {
  const [sourceMode, setSourceMode] = useState<"live" | "backtest">("live");
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    () => replaySessions[0]?.id ?? "",
  );
  const [loadedSession, setLoadedSession] = useState<PersistedSession | null>(null);
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [showAllTimelines, setShowAllTimelines] = useState(false);

  const selectedSession = useMemo(
    () => replaySessions.find((s) => s.id === selectedSessionId) ?? replaySessions[0] ?? null,
    [replaySessions, selectedSessionId],
  );

  useEffect(() => {
    if (sourceMode !== "backtest" || !selectedSession?.id) {
      setLoadedSession(null);
      return;
    }
    let cancelled = false;
    void loadBacktestSession(selectedSession.id).then((sess) => {
      if (!cancelled) setLoadedSession(sess);
    });
    return () => {
      cancelled = true;
    };
  }, [sourceMode, selectedSession?.id]);

  // Existing Edge Score computed beside Math Edge Score
  const existingEdgeScore = useMemo(() => {
    if (sourceMode === "backtest" && selectedSession) {
      const btTrades = (loadedSession?.trades ?? []).map((t) => ({
        pnl: t.netPnl,
        date: new Date((t.exitTime ?? t.entryTime) * 1000).toISOString().slice(0, 10),
        createdAt: t.entryTime * 1000,
      }));
      return computeEdgeScore(btTrades, {
        startingBalance: loadedSession?.config.startingBalance ?? selectedSession.startingBalance,
      });
    }
    return computeEdgeScore(entries, {
      startingBalance: activeChallenge?.startingBalance ?? undefined,
    });
  }, [sourceMode, selectedSession, loadedSession, entries, activeChallenge]);

  // Remaining drawdown room in dollars for active firm challenge
  const remainingDrawdownRoomDollars = useMemo(() => {
    if (!activeChallenge?.maxDrawdown) return null;
    const totalPnl = entries.reduce((s, e) => s + (Number.isFinite(e.pnl) ? e.pnl : 0), 0);
    if (activeChallenge.drawdownMode === "dynamic") {
      return activeChallenge.maxDrawdown;
    }
    return Math.max(0, activeChallenge.maxDrawdown + Math.min(0, totalPnl));
  }, [activeChallenge, entries]);

  const report: MathEdgeReport = useMemo(() => {
    if (sourceMode === "backtest" && selectedSession) {
      const adapted = (loadedSession?.trades ?? [])
        .map((t) => {
          const spec = resolveInstrumentSpec(t.symbol);
          return adaptSimTradeToMathEdge(t, spec.pointValue, spec.tickSize);
        })
        .filter((t): t is MathEdgeTrade => t !== null);
      const propRules = loadedSession?.config.propRules;
      return buildMathEdgeReport(adapted, {
        source: "backtest",
        sourceLabel: selectedSession.sessionName,
        isSample: false,
        firmMaxDrawdown: propRules?.maxDrawdown ?? null,
        remainingDrawdownRoomDollars: propRules?.maxDrawdown ?? null,
        firmTrailing: propRules?.drawdownMode === "trailing",
        firmRuleLabel: propRules?.maxDrawdown
          ? `$${propRules.maxDrawdown.toLocaleString("en-US")} DD`
          : "No firm rule",
      });
    }

    const adapted = entries
      .map((e) => adaptJournalEntryToMathEdge(e))
      .filter((t): t is MathEdgeTrade => t !== null);
    return buildMathEdgeReport(adapted, {
      source: "live",
      sourceLabel: isSamplePreview ? "Sample" : "Live",
      isSample: isSamplePreview,
      firmMaxDrawdown: activeChallenge?.maxDrawdown ?? null,
      remainingDrawdownRoomDollars,
      firmTrailing: activeChallenge?.drawdownMode === "dynamic",
      firmRuleLabel: activeChallenge?.maxDrawdown
        ? `$${activeChallenge.maxDrawdown.toLocaleString("en-US")} DD`
        : "No firm rule",
    });
  }, [sourceMode, selectedSession, loadedSession, entries, activeChallenge, isSamplePreview, remainingDrawdownRoomDollars]);

  const sampleTag = `based on ${report.coverage.withR} of ${report.coverage.totalTrades} trades`;
  const cs = report.coreStats;
  const de = report.decisionEdge;
  const pe = de.postExit;
  const adv = report.advanced;
  const sc = adv.upgradedScore;
  const isLockedScore = sc.status === "locked";

  return (
    <div className="space-y-5">
      {/* Source Switcher (Live default vs ONE Backtest session — never blended) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dfd8ca] bg-white px-4 py-3 shadow-[0_2px_10px_-4px_rgba(48,40,24,0.06)] dark:border-line dark:bg-[var(--surface)] dark:shadow-none">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[#dfd8ca] bg-[#f6f2e8] p-0.5 dark:border-line dark:bg-[var(--raised)]">
            <button
              type="button"
              onClick={() => setSourceMode("live")}
              className={cn(
                "rounded-full border border-transparent px-3.5 py-1.5 text-[12.5px] font-medium", PILL_GLOW,
                sourceMode === "live" ? "bg-gold-strong text-on-gold font-semibold dark:bg-gold" : "text-muted hover:text-ink",
              )}
            >
              {isSamplePreview ? "Sample" : "Live"}
            </button>
            <button
              type="button"
              onClick={() => setSourceMode("backtest")}
              disabled={replaySessions.length === 0}
              className={cn(
                "rounded-full border border-transparent px-3.5 py-1.5 text-[12.5px] font-medium disabled:opacity-40", PILL_GLOW,
                sourceMode === "backtest" ? "bg-gold-strong text-on-gold font-semibold dark:bg-gold" : "text-muted hover:text-ink",
              )}
            >
              Backtest
            </button>
          </div>

          {sourceMode === "backtest" && replaySessions.length > 0 && (
            <select
              aria-label="Select backtest session"
              value={selectedSession?.id ?? ""}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className={cn("rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-3 py-1.5 text-[12.5px] text-ink outline-none focus:border-gold dark:border-line dark:bg-[var(--raised)]", PILL_GLOW)}
            >
              {replaySessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.sessionName} ({s.totalTrades})
                </option>
              ))}
            </select>
          )}
        </div>

        <span className={cn("rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-3 py-1 text-[11.5px] font-medium tabular-nums text-ink dark:border-line dark:bg-[var(--raised)]", PILL_GLOW)}>
          {sampleTag}
        </span>
      </div>

      {/* Selection-Bias Warning */}
      {report.coverage.selectionBias.flagged && report.coverage.selectionBias.warning && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-600/35 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-950 dark:border-amber-500/45 dark:bg-amber-500/10 dark:text-ink">
          <span className="text-amber-700 dark:text-amber-400" aria-hidden="true">⚠</span>
          <span>{report.coverage.selectionBias.warning}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/*  SUB-TAB 1: SCORE                                                 */}
      {/* ================================================================= */}
      {section === "score" && (
        <div className="space-y-5">
          {/* Gold Hero */}
          <EdgeCard goldFrame>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-5 min-w-0">
                {isLockedScore ? (
                  <RingGauge
                    value={report.coverage.withR}
                    max={30}
                    size={114}
                    stroke={10}
                    label={`${report.coverage.withR}/30`}
                    sublabel="Locked"
                    compact
                  />
                ) : (
                  <RingGauge
                    value={sc.score}
                    max={100}
                    size={114}
                    stroke={10}
                    label={`${sc.score}`}
                    sublabel={sc.status === "provisional" ? "Provisional" : "Math Edge"}
                  />
                )}

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <EdgeScoreMiniPill
                      score={existingEdgeScore.score}
                      tier={existingEdgeScore.tier}
                      tradeCount={existingEdgeScore.tradeCount}
                      isReliable={existingEdgeScore.isReliable}
                      label="Edge Score"
                    />
                    {sc.status === "provisional" && (
                      <span className={cn("rounded-full border border-gold/45 bg-gold/15 px-2 py-0.5 text-[10.5px] font-semibold text-gold", PILL_GLOW)}>
                        Provisional
                      </span>
                    )}
                    {isSamplePreview && (
                      <span className={cn("rounded-full border border-line bg-[var(--raised)] px-2 py-0.5 text-[10.5px] font-medium text-muted", PILL_GLOW)}>
                        Sample
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-[22px] font-semibold tracking-[-0.025em] text-ink">
                    {sc.verdict}
                  </h2>
                  {sc.unlockMessage && (
                    <p className="mt-1 text-[12.5px] text-muted">{sc.unlockMessage}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:min-w-[250px]">
                <div className={cn("rounded-xl border border-[#e4ddce] bg-[#f7f3e9]/85 p-3 dark:border-line/80 dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                  <p className="text-[11px] text-muted">Average trade</p>
                  <p
                    className={cn(
                      "mt-0.5 tabular-nums text-[20px] font-semibold",
                      cs.expectancy == null
                        ? "text-muted"
                        : cs.expectancy >= 0
                          ? "text-profit"
                          : "text-loss",
                    )}
                  >
                    {fmtR(cs.expectancy)}
                  </p>
                </div>
                <div className={cn("rounded-xl border border-[#e4ddce] bg-[#f7f3e9]/85 p-3 dark:border-line/80 dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                  <p className="text-[11px] text-muted">Edge is real</p>
                  <p className="mt-0.5 tabular-nums text-[20px] font-semibold text-gold">
                    {isSamplePreview
                      ? "Sample"
                      : adv.anytimeValid.lowerBoundR != null
                        ? adv.anytimeValid.edgeIsReal
                          ? "Yes"
                          : "Not yet"
                        : "unknown"}
                  </p>
                </div>
              </div>
            </div>
          </EdgeCard>

          {/* 5 Pillar Cards (30 / 25 / 20 / 15 / 10) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatRingCard
              title="Edge is real"
              value={fmtProb(adv.sharpeInference.dsr, 1)}
              tone="gold"
              icon="spark"
              ringValue={isLockedScore ? report.coverage.withR : sc.components.deflatedSharpe.points}
              ringMax={isLockedScore ? 30 : 30}
              ringLabel={isLockedScore ? `${report.coverage.withR}` : `${Math.round(sc.components.deflatedSharpe.points)}`}
              ringColor="var(--gold)"
            />
            <StatRingCard
              title="Edge strength"
              value={fmtR(adv.portfolioPosterior.posteriorLower95R)}
              valueTone={
                adv.portfolioPosterior.posteriorLower95R == null
                  ? "ink"
                  : adv.portfolioPosterior.posteriorLower95R > 0
                    ? "profit"
                    : "loss"
              }
              tone="teal"
              icon="target"
              ringValue={isLockedScore ? report.coverage.withR : sc.components.posteriorExpectancy.points}
              ringMax={isLockedScore ? 30 : 25}
              ringLabel={isLockedScore ? `${report.coverage.withR}` : `${Math.round(sc.components.posteriorExpectancy.points)}`}
              ringColor="#34d399"
            />
            <StatRingCard
              title="Survival"
              value={report.risk.riskOfRuin != null ? fmtProb(1 - report.risk.riskOfRuin, 1) : "unknown"}
              tone="rose"
              icon="shield"
              ringValue={isLockedScore ? report.coverage.withR : sc.components.survival.points}
              ringMax={isLockedScore ? 30 : 20}
              ringLabel={isLockedScore ? `${report.coverage.withR}` : `${Math.round(sc.components.survival.points)}`}
              ringColor="#fb7185"
              onClick={onNavigateSection ? () => onNavigateSection("math-risk") : undefined}
            />
            <StatRingCard
              title="Stability"
              value={fmtProb(sc.components.stability.raw, 0)}
              tone="blue"
              icon="pulse"
              ringValue={isLockedScore ? report.coverage.withR : sc.components.stability.points}
              ringMax={isLockedScore ? 30 : 15}
              ringLabel={isLockedScore ? `${report.coverage.withR}` : `${Math.round(sc.components.stability.points)}`}
              ringColor="#38bdf8"
            />
            <StatRingCard
              title="Tail risk"
              value={adv.constrainedKelly.cvar95R != null ? `-${adv.constrainedKelly.cvar95R.toFixed(2)}R` : "unknown"}
              valueTone="loss"
              tone="violet"
              icon="flame"
              ringValue={isLockedScore ? report.coverage.withR : sc.components.tailRisk.points}
              ringMax={isLockedScore ? 30 : 10}
              ringLabel={isLockedScore ? `${report.coverage.withR}` : `${Math.round(sc.components.tailRisk.points)}`}
              ringColor="#a78bfa"
              onClick={onNavigateSection ? () => onNavigateSection("math-risk") : undefined}
            />
          </div>

          {/* Top Next Steps — full-width priority focus when 1 item, balanced 2/3-col grid otherwise */}
          {report.doNext.length === 1 ? (
            (() => {
              const item = report.doNext[0];
              const tone: BadgeTone = item.tone === "danger" ? "rose" : item.tone === "positive" ? "teal" : "gold";
              const accentBar =
                item.tone === "danger"
                  ? "bg-rose-600 dark:bg-rose-400"
                  : item.tone === "positive"
                    ? "bg-emerald-600 dark:bg-emerald-400"
                    : "bg-amber-600 dark:bg-gold";
              return (
                <EdgeCard
                  onClick={onNavigateSection && item.tone === "danger" ? () => onNavigateSection("math-risk") : undefined}
                  className="overflow-hidden"
                >
                  <span className={cn("absolute inset-y-3 left-0 w-1 rounded-r-full", accentBar)} aria-hidden="true" />
                  <div className="flex flex-col gap-3 pl-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <IconBadge tone={tone}>
                        <span className="text-[11px] font-bold">{item.priority}</span>
                      </IconBadge>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted">Priority focus</p>
                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <p className="text-[15px] font-semibold text-ink">{item.title}</p>
                          <span className="text-[12.5px] tabular-nums text-muted">{item.evidence}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      {item.impactR != null && (
                        <span className={cn("rounded-full border border-amber-600/30 bg-amber-50 px-3 py-1 tabular-nums text-[12px] font-semibold text-amber-800 dark:border-gold/35 dark:bg-gold/12 dark:text-gold", PILL_GLOW)}>
                          {fmtR(item.impactR)}
                        </span>
                      )}
                      {onNavigateSection && item.tone === "danger" && (
                        <span className={cn("inline-flex items-center gap-1 rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-3 py-1 text-[12px] font-medium text-ink dark:border-line dark:bg-[var(--raised)]", PILL_GLOW)}>
                          <span>Open Risk</span>
                          <span aria-hidden="true">→</span>
                        </span>
                      )}
                    </div>
                  </div>
                </EdgeCard>
              );
            })()
          ) : report.doNext.length > 1 ? (
            <div
              className={cn(
                "grid grid-cols-1 gap-3",
                report.doNext.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3",
              )}
            >
              {report.doNext.map((item) => (
                <EdgeCard key={item.id}>
                  <div className="flex items-center justify-between gap-2">
                    <IconBadge
                      tone={item.tone === "danger" ? "rose" : item.tone === "positive" ? "teal" : "gold"}
                    >
                      <span className="text-[11px] font-bold">{item.priority}</span>
                    </IconBadge>
                    {item.impactR != null && (
                      <span className="tabular-nums text-[12px] font-semibold text-gold">
                        {fmtR(item.impactR)}
                      </span>
                    )}
                  </div>
                  <p className="mt-2.5 text-[14px] font-semibold text-ink">{item.title}</p>
                  <p className="mt-0.5 text-[12px] tabular-nums text-muted">{item.evidence}</p>
                </EdgeCard>
              ))}
            </div>
          ) : null}

          {/* Statistics + Probability Cards (2 balanced rows of 3, zero duplicates) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatRingCard
              title="Win rate"
              value={fmtProb(cs.winRate, 1)}
              tone="teal"
              icon="target"
              ringValue={cs.winRate != null ? cs.winRate * 100 : null}
              ringMax={100}
              ringLabel={cs.breakevenWinRate != null ? `${Math.round(cs.breakevenWinRate * 100)}%` : "—"}
              ringColor="#34d399"
            />
            <StatRingCard
              title="Payoff"
              value={fmtNum(cs.payoffRatio)}
              tone="blue"
              icon="scale"
              ringValue={cs.payoffRatio != null ? Math.min(3, cs.payoffRatio) : null}
              ringMax={3}
              ringLabel={fmtNum(cs.profitFactor, 1, "—")}
              ringColor="#38bdf8"
            />
            <StatRingCard
              title="Trades needed"
              value={
                adv.sharpeInference.tradesStillNeeded != null
                  ? `${adv.sharpeInference.tradesStillNeeded}`
                  : "unknown"
              }
              tone="violet"
              icon="clock"
              ringValue={
                adv.sharpeInference.minTrackRecordLength != null
                  ? Math.min(cs.n, adv.sharpeInference.minTrackRecordLength)
                  : null
              }
              ringMax={adv.sharpeInference.minTrackRecordLength ?? 100}
              ringLabel={`${cs.n}`}
              ringColor="#a78bfa"
            />
            <StatRingCard
              title="True range"
              value={
                adv.stationaryBootstrap.ciLow != null
                  ? `${fmtR(adv.stationaryBootstrap.ciLow)}..${fmtR(adv.stationaryBootstrap.ciHigh)}`
                  : "unknown"
              }
              tone="teal"
              icon="target"
              ringValue={
                adv.stationaryBootstrap.probAboveZero != null
                  ? adv.stationaryBootstrap.probAboveZero * 100
                  : null
              }
              ringMax={100}
              ringLabel={fmtProb(adv.stationaryBootstrap.probAboveZero, 0, "—")}
              ringColor="#34d399"
            />
            <StatRingCard
              title="Win chance"
              value={fmtProb(report.winRate.probBeatsBreakeven, 1)}
              tone="blue"
              icon="scale"
              ringValue={
                report.winRate.probBeatsBreakeven != null
                  ? report.winRate.probBeatsBreakeven * 100
                  : null
              }
              ringMax={100}
              ringLabel={fmtProb(report.winRate.observed, 0, "—")}
              ringColor="#38bdf8"
            />
            <StatRingCard
              title="Overfit risk"
              value={adv.pbo.pbo != null ? fmtProb(adv.pbo.pbo, 0) : "unknown"}
              valueTone={adv.pbo.pbo != null && adv.pbo.pbo > 0.35 ? "loss" : "ink"}
              tone="violet"
              icon="layers"
              ringValue={adv.pbo.pbo != null ? (1 - adv.pbo.pbo) * 100 : null}
              ringMax={100}
              ringLabel={adv.pbo.pbo != null ? `${Math.round(adv.pbo.pbo * 100)}%` : "—"}
              ringColor="#a78bfa"
            />
          </div>

          {/* Trade Spread & Rolling Stability */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <EdgeCard className="lg:col-span-7">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconBadge tone="gold">
                    <Glyph name="pulse" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Trade spread</p>
                </div>
                <span className="tabular-nums text-[12px] text-muted">SD {fmtNum(cs.sd)}</span>
              </div>
              <div className="mt-3">
                <BellCurveChart
                  histogram={report.distribution.histogram}
                  expectancy={cs.expectancy}
                  median={cs.median}
                  avgWinR={cs.avgWinR}
                  avgLossR={cs.avgLossR}
                  totalTrades={cs.n}
                />
              </div>
            </EdgeCard>

            <EdgeCard className="lg:col-span-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconBadge tone="blue">
                    <Glyph name="pulse" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Stability</p>
                </div>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-medium", PILL_GLOW,
                    adv.changepoint.edgeDecayDetected
                      ? "bg-rose-50 text-rose-800 border border-rose-600/25 dark:border-transparent dark:bg-rose-500/15 dark:text-rose-400"
                      : "bg-emerald-50 text-emerald-800 border border-emerald-600/25 dark:border-transparent dark:bg-emerald-500/15 dark:text-emerald-400",
                  )}
                >
                  {adv.changepoint.edgeDecayDetected ? "Shift detected" : "Steady"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5 tabular-nums">
                <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                  <p className="text-[10.5px] text-muted">Recent 30%</p>
                  <p className="mt-0.5 text-[16px] font-semibold text-ink">
                    {fmtR(report.robustness.last30Expectancy)}
                  </p>
                </div>
                <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                  <p className="text-[10.5px] text-muted">Without top 5%</p>
                  <p className="mt-0.5 text-[16px] font-semibold text-ink">
                    {fmtR(report.robustness.withoutTop5Expectancy)}
                  </p>
                </div>
              </div>
              <div className="mt-2">
                <RollingSparkline points={report.robustness.rolling30} />
              </div>
            </EdgeCard>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Next-Trade Matrix */}
            <EdgeCard className="lg:col-span-5">
              <div className="flex items-center gap-2">
                <IconBadge tone="teal">
                  <Glyph name="pulse" />
                </IconBadge>
                <p className="text-[14px] font-semibold text-ink">Next trade</p>
              </div>
              <div className="mt-4 grid flex-1 grid-cols-2 grid-rows-2 gap-3 text-center tabular-nums">
                <div className={cn("flex flex-col items-center justify-center rounded-xl border border-emerald-600/25 bg-emerald-50/90 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10", PILL_GLOW)}>
                  <p className="text-[11.5px] font-medium text-emerald-950/70 dark:font-normal dark:text-muted">Win after win</p>
                  <p className="mt-1.5 text-[24px] font-semibold leading-none text-emerald-700 dark:text-emerald-400">
                    {fmtProb(report.matrices.markov.afterWin.winPct, 0, "—")}
                  </p>
                </div>
                <div className={cn("flex flex-col items-center justify-center rounded-xl border border-rose-600/25 bg-rose-50/90 p-4 dark:border-rose-500/30 dark:bg-rose-500/10", PILL_GLOW)}>
                  <p className="text-[11.5px] font-medium text-rose-950/70 dark:font-normal dark:text-muted">Loss after win</p>
                  <p className="mt-1.5 text-[24px] font-semibold leading-none text-rose-700 dark:text-rose-400">
                    {fmtProb(report.matrices.markov.afterWin.lossPct, 0, "—")}
                  </p>
                </div>
                <div className={cn("flex flex-col items-center justify-center rounded-xl border border-emerald-600/25 bg-emerald-50/90 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10", PILL_GLOW)}>
                  <p className="text-[11.5px] font-medium text-emerald-950/70 dark:font-normal dark:text-muted">Win after loss</p>
                  <p className="mt-1.5 text-[24px] font-semibold leading-none text-emerald-700 dark:text-emerald-400">
                    {fmtProb(report.matrices.markov.afterLoss.winPct, 0, "—")}
                  </p>
                </div>
                <div className={cn("flex flex-col items-center justify-center rounded-xl border border-rose-600/25 bg-rose-50/90 p-4 dark:border-rose-500/30 dark:bg-rose-500/10", PILL_GLOW)}>
                  <p className="text-[11.5px] font-medium text-rose-950/70 dark:font-normal dark:text-muted">Loss after loss</p>
                  <p className="mt-1.5 text-[24px] font-semibold leading-none text-rose-700 dark:text-rose-400">
                    {fmtProb(report.matrices.markov.afterLoss.lossPct, 0, "—")}
                  </p>
                </div>
              </div>
            </EdgeCard>

            {/* Setup Map (Tiles: setup rows × time columns, Long/Short switch) */}
            {report.matrices.setupTimeSide.length > 0 ? (
              <SetupTileMap cells={report.matrices.setupTimeSide} />
            ) : (
              <div className="lg:col-span-7">
                <LockedLineCard title="Setup map" message="Tag trades with setups to unlock" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/*  SUB-TAB 4: RISK                                                  */}
      {/* ================================================================= */}
      {section === "risk" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatRingCard
              title="Survival"
              value={report.risk.riskOfRuin != null ? fmtProb(1 - report.risk.riskOfRuin, 1) : "unknown"}
              valueTone={
                report.risk.riskOfRuin == null
                  ? "ink"
                  : report.risk.riskOfRuin > 0.1
                    ? "loss"
                    : "profit"
              }
              tone="rose"
              icon="shield"
              ringValue={report.risk.riskOfRuin != null ? (1 - report.risk.riskOfRuin) * 100 : null}
              ringMax={100}
              ringLabel={
                report.risk.riskOfRuin != null
                  ? fmtProb(1 - report.risk.riskOfRuin, 0, "—")
                  : "—"
              }
              ringColor={(report.risk.riskOfRuin ?? 0) > 0.1 ? "#fb7185" : "#34d399"}
            />
            <StatRingCard
              title="Safe risk"
              value={
                adv.constrainedKelly.safeRiskDollars != null
                  ? fmtDollars(adv.constrainedKelly.safeRiskDollars)
                  : fmtProb(adv.constrainedKelly.constrainedFraction, 1)
              }
              valueTone="gold"
              tone="gold"
              icon="dollar"
              ringValue={adv.constrainedKelly.constrainedFraction * 100}
              ringMax={25}
              ringLabel={`${(adv.constrainedKelly.constrainedFraction * 100).toFixed(1)}%`}
              ringColor="var(--gold)"
            />
            <StatRingCard
              title="Worst 5%"
              value={
                adv.constrainedKelly.cvar95Dollars != null
                  ? `-${fmtDollars(adv.constrainedKelly.cvar95Dollars)}`
                  : adv.constrainedKelly.cvar95R != null
                    ? `-${adv.constrainedKelly.cvar95R.toFixed(2)}R`
                    : "unknown"
              }
              valueTone="loss"
              tone="violet"
              icon="flame"
              ringValue={adv.constrainedKelly.cvar95R != null ? Math.min(3, adv.constrainedKelly.cvar95R) : null}
              ringMax={3}
              ringLabel={adv.constrainedKelly.cvar95R != null ? `${adv.constrainedKelly.cvar95R.toFixed(1)}R` : "—"}
              ringColor="#a78bfa"
            />
            <StatRingCard
              title="Drawdown room"
              value={fmtDollars(adv.constrainedKelly.remainingDrawdownRoomDollars)}
              tone="blue"
              icon="shield"
              ringValue={report.risk.drawdownPercentilesR?.p95 ?? null}
              ringMax={Math.max(10, report.risk.firmDrawdownR ?? 20)}
              ringLabel={
                report.risk.drawdownPercentilesR
                  ? `${report.risk.drawdownPercentilesR.p95.toFixed(0)}R`
                  : "—"
              }
              ringColor="#38bdf8"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <EdgeCard goldFrame className="lg:col-span-7">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconBadge tone="gold">
                    <Glyph name="pulse" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Equity paths</p>
                </div>
                <span className="tabular-nums text-[12px] text-muted">{report.risk.firmRuleLabel}</span>
              </div>
              <div className="mt-2">
                <EquityFanChart
                  fan={report.risk.monteCarloFan}
                  firmDrawdownR={report.risk.firmDrawdownR}
                />
              </div>
            </EdgeCard>

            <div className="grid grid-cols-1 gap-3 lg:col-span-5">
              <EdgeCard>
                <div className="flex items-center gap-2">
                  <IconBadge tone="rose">
                    <Glyph name="flame" />
                  </IconBadge>
                  <p className="text-[13px] font-semibold text-ink">Drawdown</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Typical</span>
                    <p className="text-[15px] font-semibold text-ink">
                      {report.risk.drawdownPercentilesR ? `${report.risk.drawdownPercentilesR.p50.toFixed(1)}R` : "—"}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Bad</span>
                    <p className="text-[15px] font-semibold text-ink">
                      {report.risk.drawdownPercentilesR ? `${report.risk.drawdownPercentilesR.p75.toFixed(1)}R` : "—"}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Extreme</span>
                    <p className="text-[15px] font-semibold text-loss">
                      {report.risk.drawdownPercentilesR ? `${report.risk.drawdownPercentilesR.p95.toFixed(1)}R` : "—"}
                    </p>
                  </div>
                </div>
              </EdgeCard>

              <EdgeCard>
                <div className="flex items-center gap-2">
                  <IconBadge tone="blue">
                    <Glyph name="clock" />
                  </IconBadge>
                  <p className="text-[13px] font-semibold text-ink">Losing streaks</p>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Typical</span>
                    <p className="text-[15px] font-semibold text-ink">
                      {report.risk.streakPercentiles?.p50 ?? "—"}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Bad</span>
                    <p className="text-[15px] font-semibold text-ink">
                      {report.risk.streakPercentiles?.p75 ?? "—"}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 py-2 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <span className="text-[10px] text-muted">Extreme</span>
                    <p className="text-[15px] font-semibold text-loss">
                      {report.risk.streakPercentiles?.p95 ?? "—"}
                    </p>
                  </div>
                </div>
              </EdgeCard>
            </div>
          </div>

          {/* Decisions + Timing Map (inside Risk) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <EdgeCard goldFrame className="lg:col-span-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconBadge tone="gold">
                    <Glyph name="layers" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Decisions</p>
                </div>
                <span className="tabular-nums text-[12px] font-semibold text-gold">
                  {fmtR(de.netDecisionValueR, true, "—")}
                </span>
              </div>
              <div className="mt-3">
                <DecisionDonut items={de.byType} />
              </div>
            </EdgeCard>

            <EdgeCard className="lg:col-span-7">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <IconBadge tone="blue">
                    <Glyph name="grid" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Timing map</p>
                </div>
                <span className="tabular-nums text-[11.5px] text-muted">
                  {de.resolvedDecisions} resolved
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-separate border-spacing-1.5 text-[11.5px] tabular-nums">
                  <thead>
                    <tr>
                      <th className="py-1 text-left font-medium text-muted">R</th>
                      {de.heatmap.timeBuckets.map((tb) => (
                        <th key={tb} className="py-1 text-center font-medium text-muted">
                          {tb}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {de.heatmap.rBuckets.map((rb) => (
                      <tr key={rb}>
                        <td className="whitespace-nowrap pr-2 font-medium text-ink">{rb}</td>
                        {de.heatmap.timeBuckets.map((tb) => {
                          const cell = de.heatmap.cells.find((c) => c.rBucket === rb && c.timeBucket === tb);
                          const v = cell?.avgValueR ?? null;
                          const bg =
                            v == null
                              ? "border border-[#e7e1d4] bg-[#f7f3e9]/75 text-muted dark:border-transparent dark:bg-[var(--raised)]/60"
                              : v > 0.05
                                ? "bg-emerald-50 text-emerald-800 border border-emerald-600/30 dark:bg-emerald-500/20 dark:text-emerald-400 dark:border-emerald-500/35"
                                : v < -0.05
                                  ? "bg-rose-50 text-rose-800 border border-rose-600/30 dark:bg-rose-500/20 dark:text-rose-400 dark:border-rose-500/35"
                                  : "bg-amber-50 text-amber-800 border border-amber-600/30 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30";
                          return (
                            <td key={tb} className={cn("rounded-xl px-2 py-2 text-center", PILL_GLOW, bg)}>
                              <div className="font-semibold">{v != null ? fmtR(v, true, "—") : "—"}</div>
                              <div className="text-[10px] opacity-75">n={cell?.resolvedCount ?? 0}</div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </EdgeCard>
          </div>

          {/* Execution & Post-Exit */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {report.execution.locked ? (
              <LockedLineCard title="Execution" message="Record live trades to unlock" />
            ) : (
              <EdgeCard>
                <div className="flex items-center gap-2">
                  <IconBadge tone="teal">
                    <Glyph name="target" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Execution</p>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Best run</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-profit">{fmtR(report.execution.avgMfeR, true, "—")}</p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Worst dip</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-loss">{fmtR(report.execution.avgMaeR, false, "—")}</p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Run ratio</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-ink">{fmtNum(report.execution.edgeRatio, 2, "—")}</p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Capture</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-gold">{fmtProb(report.execution.exitEfficiency, 0, "—")}</p>
                  </div>
                </div>
              </EdgeCard>
            )}

            {pe.trackedCount === 0 ? (
              <LockedLineCard title="After exit" message="Close live trades to track" />
            ) : (
              <EdgeCard>
                <div className="flex items-center gap-2">
                  <IconBadge tone="violet">
                    <Glyph name="clock" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">After exit</p>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">BE net</p>
                    <p className={cn("mt-0.5 text-[16px] font-semibold", (pe.breakevenNetDeltaR ?? 0) >= 0 ? "text-profit" : "text-loss")}>
                      {fmtR(pe.breakevenNetDeltaR, true, "—")}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Stops → TP</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-ink">
                      {fmtProb(pe.stopOutsHitTpRate, 0, "—")}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Extra stop</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-gold">
                      {fmtR(pe.extraStopRoomP75R, false, "—")}
                    </p>
                  </div>
                  <div className={cn("rounded-xl border border-[#e7e1d4] bg-[#f7f3e9]/80 p-2.5 dark:border-transparent dark:bg-[var(--raised)]/60", PILL_GLOW)}>
                    <p className="text-[10.5px] text-muted">Left on table</p>
                    <p className="mt-0.5 text-[16px] font-semibold text-ink">
                      {fmtR(pe.avgMoneyLeftR, false, "—")}
                    </p>
                  </div>
                </div>
              </EdgeCard>
            )}
          </div>

          {/* Per-Trade Decision Timelines (compact top 3 by default, expandable) */}
          {de.timelines.length > 0 ? (
            <EdgeCard>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <IconBadge tone="gold">
                    <Glyph name="clock" />
                  </IconBadge>
                  <p className="text-[14px] font-semibold text-ink">Trade timelines</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-[11.5px] text-muted">
                    {showAllTimelines ? Math.min(12, de.timelines.length) : Math.min(3, de.timelines.length)} of {Math.min(12, de.timelines.length)}
                  </span>
                  {de.timelines.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllTimelines((v) => !v)}
                      className={cn("rounded-full border border-[#dfd8ca] bg-[#f6f2e8] px-2.5 py-1 text-[11px] font-medium text-ink dark:border-line dark:bg-[var(--raised)]", PILL_GLOW)}
                    >
                      {showAllTimelines ? "Show less" : `Show all (${Math.min(12, de.timelines.length)})`}
                    </button>
                  )}
                </div>
              </div>
              <div className={cn("mt-3 space-y-2", showAllTimelines && "max-h-[420px] overflow-y-auto pr-1")}>
                {de.timelines.slice(0, showAllTimelines ? 12 : 3).map((tl) => {
                  const isOpen = expandedTradeId === tl.tradeId;
                  return (
                    <div
                      key={tl.tradeId}
                      className="me-pill rounded-xl border border-[#e5decf] bg-[#faf7f0] transition-all duration-200 [&:hover:not(:has(.me-pill:hover))]:border-amber-600/80 [&:hover:not(:has(.me-pill:hover))]:shadow-[0_0_12px_-1px_rgba(183,142,62,0.34)] dark:border-line/80 dark:bg-[var(--raised)]/40 dark:[&:hover:not(:has(.me-pill:hover))]:border-gold/85 dark:[&:hover:not(:has(.me-pill:hover))]:shadow-[0_0_14px_-1px_rgba(216,179,106,0.32)]"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedTradeId(isOpen ? null : tl.tradeId)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12.5px]"
                      >
                        <span className="flex items-center gap-2 font-medium text-ink">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                              tl.direction === "long"
                                ? "bg-emerald-600/14 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400"
                                : "bg-rose-600/14 text-rose-800 dark:bg-rose-500/15 dark:text-rose-400",
                            )}
                          >
                            {tl.direction}
                          </span>
                          <span>{tl.instrument}</span>
                          <span className="text-muted">{tl.date}</span>
                        </span>
                        <span className="flex items-center gap-3 tabular-nums">
                          <span className="text-muted">{fmtR(tl.actualR)}</span>
                          <span
                            className={cn(
                              "font-semibold",
                              tl.netDecisionValueR == null
                                ? "text-muted"
                                : tl.netDecisionValueR >= 0
                                  ? "text-profit"
                                  : "text-loss",
                            )}
                          >
                            {tl.netDecisionValueR != null ? fmtR(tl.netDecisionValueR) : "Unresolved"}
                          </span>
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-[#e5decf] px-3.5 py-3 space-y-2 dark:border-line/70">
                          {tl.actions.map((a) => {
                            const meta = DECISION_TYPE_META[a.type];
                            return (
                              <div
                                key={a.id}
                                className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ebe5d9] bg-white px-3 py-2 text-[12px] tabular-nums dark:border-transparent dark:bg-[var(--surface)]", PILL_GLOW)}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
                                  <span className="font-semibold text-ink">{meta.shortLabel}</span>
                                  <span className="text-muted">+{fmtDur(a.timeSinceEntryMs)}</span>
                                  {a.currentR != null && <span className="text-muted">{fmtR(a.currentR)}</span>}
                                </div>
                                <div>
                                  {a.status === "resolved" ? (
                                    <span
                                      className={cn(
                                        "font-semibold",
                                        (a.valueR ?? 0) >= 0 ? "text-profit" : "text-loss",
                                      )}
                                    >
                                      {fmtR(a.valueR)}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-muted">Unresolved</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </EdgeCard>
          ) : (
            <LockedLineCard title="Trade timelines" message="Take live trades to inspect moves" />
          )}
        </div>
      )}
    </div>
  );
}

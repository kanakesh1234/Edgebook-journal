"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { Challenge, CurrencyCode, JournalEntry, NoTradeLog } from "@/lib/types";
import {
  computeDisciplineStats,
  computeFourWeekHeatmap,
  computeHalfHourStats,
  computeHoldScatterStats,
  computeSlices,
  computeStrongestWeekday,
  type HalfHourBucket,
  type HoldScatterPoint,
  type StatUnit,
} from "@/lib/stats";
import { runMonteCarlo } from "@/lib/lab/monte-carlo";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StrongestDayMark } from "@/components/analytics/strongest-day-mark";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

function formatSignedR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

function formatHoldLabel(mins: number): string {
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function OverviewChartsRow({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <HoldTimeAnalyticsCard entries={entries} unit={unit} currency={currency} />
      <HoldTimeScatterCard entries={entries} unit={unit} currency={currency} />
      <HalfHourPnlCard entries={entries} unit={unit} currency={currency} />
    </div>
  );
}

const HOLD_BUCKETS = [
  { id: "lt5", label: "<5m", min: 0, max: 5 },
  { id: "5to15", label: "5–15m", min: 5, max: 15 },
  { id: "15to30", label: "15–30m", min: 15, max: 30 },
  { id: "30to60", label: "30–60m", min: 30, max: 60 },
  { id: "60plus", label: "1h+", min: 60, max: Infinity },
] as const;

function HoldTimeAnalyticsCard({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const scatter = useMemo(() => computeHoldScatterStats(entries), [entries]);

  const summary = useMemo(() => {
    const pts = scatter.points;
    const allAvg = pts.length > 0 ? pts.reduce((s, p) => s + p.holdMin, 0) / pts.length : null;
    const wins = pts.filter((p) => p.isWin === true);
    const losses = pts.filter((p) => p.isWin === false);
    const winAvg = wins.length > 0 ? wins.reduce((s, p) => s + p.holdMin, 0) / wins.length : null;
    const lossAvg = losses.length > 0 ? losses.reduce((s, p) => s + p.holdMin, 0) / losses.length : null;

    const buckets = HOLD_BUCKETS.map((b) => {
      const inB = pts.filter((p) => p.holdMin >= b.min && p.holdMin < b.max);
      const netPnl = inB.reduce((s, p) => s + p.pnl, 0);
      const totalR = inB.reduce((s, p) => s + (p.rr ?? 0), 0);
      const bWins = inB.filter((p) => p.isWin === true).length;
      const bDecided = inB.filter((p) => p.isWin !== null).length;
      return {
        ...b,
        trades: inB.length,
        netPnl,
        totalR,
        winRate: bDecided > 0 ? bWins / bDecided : 0,
      };
    });

    return { allAvg, winAvg, lossAvg, buckets, count: pts.length };
  }, [scatter.points]);

  const layout = useMemo(() => {
    const W = 520;
    const H = 156;
    const padL = 48;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const vals = summary.buckets.map((b) => (unit === "r" ? b.totalR : b.netPnl));
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(0, ...vals);
    const span = Math.max(rawMax - rawMin, unit === "r" ? 1 : 50);
    const yMin = rawMin - span * 0.1;
    const yMax = rawMax + span * 0.12;
    const toY = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;
    const stepW = plotW / summary.buckets.length;
    const barW = Math.min(44, Math.max(18, stepW * 0.48));
    return { W, H, padL, padR, padT, padB, plotW, plotH, yMin, yMax, toY, stepW, barW };
  }, [summary.buckets, unit]);

  const zeroY = layout.toY(0);
  const hovered = hoveredId ? summary.buckets.find((b) => b.id === hoveredId) ?? null : null;

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
      className="panel relative flex flex-col justify-between p-5 lg:col-span-12"
      aria-label="Hold time analytics"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            Hold time
          </h2>
          <p className="mt-0.5 text-[12px] text-muted">
            P&amp;L by hold-time bucket
          </p>
        </div>

        <dl className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div>
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">Avg hold</dt>
            <dd className="kpi num mt-0.5 text-[18px] font-semibold text-ink">
              {summary.allAvg != null ? formatHoldLabel(summary.allAvg) : "—"}
            </dd>
          </div>
          <div className="h-7 w-px bg-line-soft" aria-hidden />
          <div>
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">Winners</dt>
            <dd className="kpi num mt-0.5 text-[18px] font-semibold text-profit">
              {summary.winAvg != null ? formatHoldLabel(summary.winAvg) : "—"}
            </dd>
          </div>
          <div className="h-7 w-px bg-line-soft" aria-hidden />
          <div>
            <dt className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">Losers</dt>
            <dd className="kpi num mt-0.5 text-[18px] font-semibold text-loss">
              {summary.lossAvg != null ? formatHoldLabel(summary.lossAvg) : "—"}
            </dd>
          </div>
        </dl>
      </div>

      {summary.count === 0 ? (
        <div className="flex h-[156px] items-center justify-center rounded-[12px] border border-dashed border-line-soft px-4 text-center text-[13px] text-muted">
          Log hold time or entry &amp; exit times to see hold-time buckets.
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${layout.W} ${layout.H}`}
            className="block h-[156px] w-full overflow-visible"
            role="img"
            aria-label="Bar chart of net P&L by trade hold time bucket"
          >
            {[layout.yMax, 0, layout.yMin].map((val, idx) => {
              const y = layout.toY(val);
              const isZero = idx === 1;
              return (
                <g key={idx}>
                  <line
                    x1={layout.padL}
                    x2={layout.W - layout.padR}
                    y1={y}
                    y2={y}
                    stroke={isZero ? "var(--line-strong)" : "var(--line-soft)"}
                    strokeWidth={isZero ? 1.1 : 1}
                    strokeDasharray={isZero ? undefined : "3 3"}
                  />
                  <text
                    x={layout.padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="num fill-faint text-[10px]"
                  >
                    {unit === "r"
                      ? `${val === 0 ? "0" : val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}R`
                      : val === 0
                        ? formatMoney(0, currency, { compact: true })
                        : formatSignedMoney(val, currency, { compact: true })}
                  </text>
                </g>
              );
            })}

            {summary.buckets.map((b, i) => {
              const val = unit === "r" ? b.totalR : b.netPnl;
              const cx = layout.padL + i * layout.stepW + layout.stepW / 2;
              const x = cx - layout.barW / 2;
              const yVal = layout.toY(val);
              const barY = val >= 0 ? yVal : zeroY;
              const barH = b.trades > 0 ? Math.max(3, Math.abs(zeroY - yVal)) : 2;
              const active = hoveredId === b.id;
              const fill =
                b.trades === 0
                  ? "var(--line-strong)"
                  : val > 0
                    ? "var(--profit)"
                    : val < 0
                      ? "var(--loss)"
                      : "var(--muted)";

              return (
                <g
                  key={b.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredId(b.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <rect
                    x={cx - layout.stepW / 2}
                    y={layout.padT}
                    width={layout.stepW}
                    height={layout.plotH}
                    fill="transparent"
                  />
                  <rect
                    x={x}
                    y={barY}
                    width={layout.barW}
                    height={barH}
                    rx={5}
                    fill={fill}
                    fillOpacity={b.trades === 0 ? 0.3 : active ? 0.98 : 0.78}
                  />
                  <text
                    x={cx}
                    y={layout.H - 6}
                    textAnchor="middle"
                    className={cn("num text-[10.5px]", active ? "fill-ink font-medium" : "fill-faint")}
                  >
                    {b.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {hovered && (
            <div
              className="pointer-events-none absolute top-1 right-1 z-20 rounded-full border border-line bg-overlay/95 px-3 py-1 text-[11.5px] shadow-[var(--shadow-rest)] backdrop-blur-md"
              role="status"
            >
              <span className="font-medium text-ink">{hovered.label}</span>
              <span className="text-faint">
                {" "}· {hovered.trades} {hovered.trades === 1 ? "trade" : "trades"}
                {hovered.trades > 0 ? ` · ${Math.round(hovered.winRate * 100)}%` : ""} ·{" "}
              </span>
              <span
                className={cn(
                  "num font-medium",
                  (unit === "r" ? hovered.totalR : hovered.netPnl) > 0
                    ? "text-profit"
                    : (unit === "r" ? hovered.totalR : hovered.netPnl) < 0
                      ? "text-loss"
                      : "text-muted",
                )}
              >
                {unit === "r"
                  ? formatSignedR(hovered.totalR)
                  : formatSignedMoney(hovered.netPnl, currency)}
              </span>
            </div>
          )}
        </div>
      )}
    </motion.section>
  );
}

function HoldTimeScatterCard({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const scatter = useMemo(() => computeHoldScatterStats(entries), [entries]);

  const plotPoints = useMemo(() => {
    if (unit === "r") {
      return scatter.points.filter((p): p is HoldScatterPoint & { rr: number } => p.rr !== null);
    }
    return scatter.points;
  }, [scatter.points, unit]);

  const layout = useMemo(() => {
    const W = 520;
    const H = 220;
    const padL = 50;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxHold = Math.max(50, ...plotPoints.map((p) => p.holdMin));
    const vals = plotPoints.map((p) => (unit === "r" ? (p.rr ?? 0) : p.pnl));
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(0, ...vals);
    const span = Math.max(rawMax - rawMin, unit === "r" ? 2 : 100);
    const yMin = rawMin - span * 0.08;
    const yMax = rawMax + span * 0.08;

    const toX = (m: number) => padL + (Math.min(maxHold, Math.max(0, m)) / maxHold) * plotW;
    const toY = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;

    const xTicks =
      maxHold <= 60
        ? [0, 10, 20, 30, 40, 50]
        : [0, 20, Math.round(maxHold * 0.5), Math.round(maxHold * 0.75), Math.round(maxHold)];

    return { W, H, padL, padR, padT, padB, plotW, plotH, maxHold, yMin, yMax, toX, toY, xTicks };
  }, [plotPoints, unit]);

  const hovered = hoveredIdx != null ? plotPoints[hoveredIdx] ?? null : null;
  const zeroY = layout.toY(0);
  const split20X = layout.toX(20);

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
      className="panel relative flex flex-col justify-between p-5 lg:col-span-6"
      aria-label="Hold time by result"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            Hold time × result
          </h2>
          <p className="mt-0.5 text-[12px] text-muted">
            {scatter.medianHoldMin != null
              ? `Median hold ${formatHoldLabel(scatter.medianHoldMin)}`
              : "Trade duration vs outcome"}
          </p>
        </div>
        <span className="num text-[12px] text-faint">
          {scatter.split20m.total > 0
            ? `20m+ · won ${scatter.split20m.won}, lost ${scatter.split20m.lost}`
            : "No 20m+ trades"}
        </span>
      </div>

      {plotPoints.length === 0 ? (
        <div className="flex h-[220px] items-center justify-center rounded-[10px] border border-dashed border-line-soft px-4 text-center text-[13px] text-muted">
          {unit === "r"
            ? "Add exit times and R-multiples to plot hold-time scatter."
            : "Add entry and exit times to plot hold-time scatter."}
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${layout.W} ${layout.H}`}
            className="block h-[220px] w-full overflow-visible"
            role="img"
            aria-label="Scatter plot of trade hold time in minutes versus result"
          >
            {/* Y-axis min / 0 / max labels & subtle gridlines */}
            {[layout.yMax, 0, layout.yMin].map((val, idx) => {
              const y = layout.toY(val);
              const isZero = idx === 1;
              return (
                <g key={idx}>
                  <line
                    x1={layout.padL}
                    x2={layout.W - layout.padR}
                    y1={y}
                    y2={y}
                    stroke={isZero ? "var(--line-strong)" : "var(--line-soft)"}
                    strokeWidth={isZero ? 1.1 : 1}
                    strokeDasharray={isZero ? undefined : "3 3"}
                  />
                  <text
                    x={layout.padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="num fill-faint text-[10px]"
                  >
                    {unit === "r"
                      ? `${val === 0 ? "0" : val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}R`
                      : val === 0
                        ? formatMoney(0, currency, { compact: true })
                        : formatSignedMoney(val, currency, { compact: true })}
                  </text>
                </g>
              );
            })}

            {/* Vertical 20-minute threshold line */}
            <line
              x1={split20X}
              x2={split20X}
              y1={layout.padT}
              y2={layout.H - layout.padB}
              stroke="var(--line-strong)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text
              x={split20X + 4}
              y={layout.padT + 10}
              className="num fill-muted text-[10px]"
            >
              20m
            </text>

            {/* X-axis ticks */}
            {layout.xTicks.map((m) => (
              <text
                key={m}
                x={layout.toX(m)}
                y={layout.H - 6}
                textAnchor="middle"
                className="num fill-faint text-[10px]"
              >
                {m}m
              </text>
            ))}

            {/* Points */}
            {plotPoints.map((pt, i) => {
              const cx = layout.toX(pt.holdMin);
              const yVal = unit === "r" ? (pt.rr ?? 0) : pt.pnl;
              const cy = layout.toY(yVal);
              const active = hoveredIdx === i;
              const fill =
                pt.isWin === true
                  ? "var(--profit)"
                  : pt.isWin === false
                    ? "var(--loss)"
                    : "var(--muted)";
              return (
                <circle
                  key={`${pt.date}-${pt.symbol}-${i}`}
                  cx={cx}
                  cy={Number.isFinite(cy) ? cy : zeroY}
                  r={active ? 5.5 : 3.5}
                  fill={fill}
                  fillOpacity={active ? 1 : 0.78}
                  stroke={active ? "var(--ink)" : "var(--surface)"}
                  strokeWidth={active ? 1.5 : 0.75}
                  className="cursor-pointer transition-[r,fill-opacity] duration-150"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              );
            })}
          </svg>

          {hovered && (
            <div
              className="pointer-events-none absolute top-1 right-1 z-20 rounded-full border border-line bg-overlay/95 px-3 py-1 text-[11.5px] shadow-[var(--shadow-rest)] backdrop-blur-md"
              role="status"
            >
              <span className="font-medium text-ink">{hovered.symbol}</span>
              <span className="text-faint"> · {formatHoldLabel(hovered.holdMin)} · </span>
              <span
                className={cn(
                  "num font-medium",
                  hovered.isWin === true
                    ? "text-profit"
                    : hovered.isWin === false
                      ? "text-loss"
                      : "text-muted",
                )}
              >
                {unit === "r"
                  ? formatSignedR(hovered.rr ?? 0)
                  : formatSignedMoney(hovered.pnl, currency)}
              </span>
            </div>
          )}
        </div>
      )}
    </motion.section>
  );
}

function HalfHourPnlCard({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [hoveredSlot, setHoveredSlot] = useState<string | null>(null);

  const buckets = useMemo(() => computeHalfHourStats(entries), [entries]);

  const bestBucket = useMemo<HalfHourBucket | null>(() => {
    if (buckets.length === 0) return null;
    return buckets.reduce((best, cur) => {
      const bv = unit === "r" ? best.totalR : best.netPnl;
      const cv = unit === "r" ? cur.totalR : cur.netPnl;
      return cv > bv ? cur : best;
    }, buckets[0]!);
  }, [buckets, unit]);

  const layout = useMemo(() => {
    const W = 520;
    const H = 220;
    const padL = 50;
    const padR = 12;
    const padT = 16;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const vals = buckets.map((b) => (unit === "r" ? b.totalR : b.netPnl));
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(0, ...vals);
    const span = Math.max(rawMax - rawMin, unit === "r" ? 1 : 50);
    const yMin = rawMin - span * 0.08;
    const yMax = rawMax + span * 0.1;

    const toY = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;
    const count = Math.max(1, buckets.length);
    const stepW = plotW / count;
    const barW = Math.min(28, Math.max(6, stepW * 0.62));
    const labelStride = count <= 8 ? 1 : count <= 14 ? 2 : 3;

    return { W, H, padL, padR, padT, padB, plotW, plotH, yMin, yMax, toY, stepW, barW, labelStride };
  }, [buckets, unit]);

  const hovered = hoveredSlot ? buckets.find((b) => b.slot === hoveredSlot) ?? null : null;
  const zeroY = layout.toY(0);

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: reduce ? 0 : 0.04, ease: EASE_IOS }}
      className="panel relative flex flex-col justify-between p-5 lg:col-span-6"
      aria-label="P&L by half hour, New York time"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            P&amp;L by half hour · NY time
          </h2>
          <p className="mt-0.5 text-[12px] text-muted">
            30-minute entry windows
          </p>
        </div>
        {bestBucket && (
          <span className="num text-[12px] font-medium text-ink">
            Best {bestBucket.slot} ·{" "}
            <span
              className={
                (unit === "r" ? bestBucket.totalR : bestBucket.netPnl) >= 0
                  ? "text-profit"
                  : "text-loss"
              }
            >
              {unit === "r"
                ? formatSignedR(bestBucket.totalR)
                : formatSignedMoney(bestBucket.netPnl, currency, { compact: true })}
            </span>
          </span>
        )}
      </div>

      {buckets.length === 0 ? (
        <div className="flex h-[220px] items-center justify-center rounded-[10px] border border-dashed border-line-soft px-4 text-center text-[13px] text-muted">
          Add NY entry times to group performance by 30-minute window.
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${layout.W} ${layout.H}`}
            className="block h-[220px] w-full overflow-visible"
            role="img"
            aria-label="Bar chart of P&L by 30-minute New York time window"
          >
            {[layout.yMax, 0, layout.yMin].map((val, idx) => {
              const y = layout.toY(val);
              const isZero = idx === 1;
              return (
                <g key={idx}>
                  <line
                    x1={layout.padL}
                    x2={layout.W - layout.padR}
                    y1={y}
                    y2={y}
                    stroke={isZero ? "var(--line-strong)" : "var(--line-soft)"}
                    strokeWidth={isZero ? 1.1 : 1}
                    strokeDasharray={isZero ? undefined : "3 3"}
                  />
                  <text
                    x={layout.padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="num fill-faint text-[10px]"
                  >
                    {unit === "r"
                      ? `${val === 0 ? "0" : val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}R`
                      : val === 0
                        ? formatMoney(0, currency, { compact: true })
                        : formatSignedMoney(val, currency, { compact: true })}
                  </text>
                </g>
              );
            })}

            {buckets.map((b, i) => {
              const val = unit === "r" ? b.totalR : b.netPnl;
              const cx = layout.padL + i * layout.stepW + layout.stepW / 2;
              const x = cx - layout.barW / 2;
              const yVal = layout.toY(val);
              const barY = val >= 0 ? yVal : zeroY;
              const barH = Math.max(2, Math.abs(zeroY - yVal));
              const isBest = bestBucket?.slot === b.slot && val > 0;
              const active = hoveredSlot === b.slot;
              const fill =
                val > 0 ? "var(--profit)" : val < 0 ? "var(--loss)" : "var(--muted)";

              return (
                <g
                  key={b.slot}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredSlot(b.slot)}
                  onMouseLeave={() => setHoveredSlot(null)}
                >
                  <rect
                    x={cx - layout.stepW / 2}
                    y={layout.padT}
                    width={layout.stepW}
                    height={layout.plotH}
                    fill="transparent"
                  />
                  <rect
                    x={x}
                    y={barY}
                    width={layout.barW}
                    height={barH}
                    rx={3}
                    fill={fill}
                    fillOpacity={active || isBest ? 0.95 : 0.72}
                    stroke={isBest ? "var(--gold)" : undefined}
                    strokeWidth={isBest ? 1.2 : 0}
                  />
                  {(i % layout.labelStride === 0 || isBest) && (
                    <text
                      x={cx}
                      y={layout.H - 6}
                      textAnchor="middle"
                      className={cn(
                        "num text-[10px]",
                        isBest ? "fill-ink font-medium" : "fill-faint",
                      )}
                    >
                      {b.slot}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hovered && (
            <div
              className="pointer-events-none absolute top-1 right-1 z-20 rounded-full border border-line bg-overlay/95 px-3 py-1 text-[11.5px] shadow-[var(--shadow-rest)] backdrop-blur-md"
              role="status"
            >
              <span className="num font-medium text-ink">{hovered.slot} NY</span>
              <span className="text-faint">
                {" "}
                · {hovered.trades} {hovered.trades === 1 ? "trade" : "trades"} ·{" "}
                {Math.round(hovered.winRate * 100)}% ·{" "}
              </span>
              <span
                className={cn(
                  "num font-medium",
                  (unit === "r" ? hovered.totalR : hovered.netPnl) > 0
                    ? "text-profit"
                    : (unit === "r" ? hovered.totalR : hovered.netPnl) < 0
                      ? "text-loss"
                      : "text-muted",
                )}
              >
                {unit === "r"
                  ? formatSignedR(hovered.totalR)
                  : formatSignedMoney(hovered.netPnl, currency)}
              </span>
            </div>
          )}
        </div>
      )}
    </motion.section>
  );
}

export function WorthKnowingRow({
  entries,
  unit,
  currency,
  challenge,
  dayLogs,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
  challenge: Challenge | null;
  dayLogs: NoTradeLog[];
}) {
  const reduce = useReducedMotion();

  const passOdds = useMemo(() => {
    if (
      !challenge ||
      challenge.accountKind !== "evaluation" ||
      challenge.startingBalance == null ||
      challenge.startingBalance <= 0 ||
      challenge.targetBalance == null ||
      challenge.targetBalance <= challenge.startingBalance ||
      challenge.maxDrawdown == null ||
      challenge.maxDrawdown <= 0
    ) {
      return { status: "no_eval" as const };
    }

    const decided = entries.filter((e) => e.pnl !== 0);
    const wins = decided.filter((e) => e.pnl > 0);
    const losses = decided.filter((e) => e.pnl < 0);
    if (decided.length < 5 || wins.length === 0 || losses.length === 0) {
      return { status: "insufficient" as const, challengeName: challenge.name };
    }

    const winRate = wins.length / decided.length;
    const meanLossUsd = losses.reduce((s, e) => s + Math.abs(e.pnl), 0) / losses.length;
    const meanWinUsd = wins.reduce((s, e) => s + e.pnl, 0) / wins.length;
    const avgWinR = meanLossUsd > 0 ? meanWinUsd / meanLossUsd : 1;
    const uniqueDays = Math.max(1, new Set(entries.map((e) => e.date)).size);
    const tradesPerDay = Math.max(1, Math.min(10, Math.round(entries.length / uniqueDays)));

    const targetUsd = challenge.targetBalance - challenge.startingBalance;
    const maxDrawdownUsd = challenge.maxDrawdown;
    const drawdownMode =
      challenge.drawdownMode === "static"
        ? ("static" as const)
        : challenge.trailingBasis === "eod"
          ? ("eod" as const)
          : ("intraday" as const);
    const lockProfitUsd =
      challenge.lockLevelDelta != null ? maxDrawdownUsd + challenge.lockLevelDelta : null;

    const mc = runMonteCarlo({
      targetUsd,
      maxDrawdownUsd,
      drawdownMode,
      lockProfitUsd,
      dailyLossLimitUsd: challenge.dailyLossLimit ?? null,
      winRate,
      avgWinR,
      avgLossR: 1,
      riskPerTradeUsd: meanLossUsd,
      tradesPerDay,
      runs: 500,
      maxDays: 60,
      seed: 42,
    });

    return {
      status: "ready" as const,
      passRatePct: mc.passRatePct,
      medianDaysToPass: mc.medianDaysToPass,
      meanLossUsd,
      challengeName: challenge.name,
    };
  }, [challenge, entries]);

  const bestWindow = useMemo(() => {
    const daySlices = computeSlices(entries, "day");
    if (daySlices.length === 0) return null;
    const sorted = [...daySlices].sort((a, b) => {
      const va = unit === "r" ? a.totalR : a.netPnl;
      const vb = unit === "r" ? b.totalR : b.netPnl;
      return vb - va;
    });
    const top = sorted[0];
    if (!top) return null;
    const val = unit === "r" ? top.totalR : top.netPnl;
    if (val <= 0) return null;
    return top;
  }, [entries, unit]);

  const discipline = useMemo(() => computeDisciplineStats(entries), [entries]);
  const totalCheckedDays = discipline.keptDays + discipline.brokenDays;
  const noTradeDaysCount = dayLogs.length;

  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
      className="grid grid-cols-1 gap-5 md:grid-cols-3"
      aria-label="Worth knowing"
    >
      {/* 1. Pass odds */}
      <section className="panel flex flex-col justify-between p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Pass odds
          </p>
          <Link
            href="/lab"
            className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
          >
            Lab ›
          </Link>
        </div>

        <div className="mt-3">
          {passOdds.status === "no_eval" ? (
            <>
              <p className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                No active eval
              </p>
              <p className="mt-1 text-[12px] text-muted">
                <Link href="/lab" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
                  Set up an evaluation in Lab
                </Link>
              </p>
            </>
          ) : passOdds.status === "insufficient" ? (
            <>
              <p className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                Need 5+ trades
              </p>
              <p className="mt-1 text-[12px] text-muted">
                {passOdds.challengeName} · log wins &amp; losses
              </p>
            </>
          ) : (
            <>
              <p className="kpi num text-[30px] leading-none text-ink">
                {passOdds.passRatePct}%
              </p>
              <p className="num mt-1.5 text-[12px] text-muted">
                at {formatMoney(passOdds.meanLossUsd, currency, { compact: true })} avg loss
                {passOdds.medianDaysToPass != null ? ` · ~${passOdds.medianDaysToPass}d` : ""}
              </p>
              <p className="mt-2 truncate text-[11.5px] text-faint">
                {passOdds.challengeName}
              </p>
            </>
          )}
        </div>
      </section>

      {/* 2. Best window */}
      <section className="panel flex flex-col justify-between p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Best window
          </p>
          <Link
            href="/journal"
            className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
          >
            Trades ›
          </Link>
        </div>

        <div className="mt-3">
          {bestWindow ? (
            <>
              <p className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                {bestWindow.label}
              </p>
              <p className="num mt-1.5 text-[12px] text-muted">
                <span className="font-medium text-profit">
                  {unit === "r"
                    ? formatSignedR(bestWindow.totalR)
                    : formatSignedMoney(bestWindow.netPnl, currency, { compact: true })}
                </span>
                {" · "}
                {bestWindow.trades} {bestWindow.trades === 1 ? "trade" : "trades"} ·{" "}
                {Math.round(bestWindow.winRate * 100)}% win
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                —
              </p>
              <p className="mt-1 text-[12px] text-muted">
                No winning day window yet
              </p>
            </>
          )}
        </div>
      </section>

      {/* 3. Rules kept */}
      <section className="panel flex flex-col justify-between p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Rules kept
          </p>
          <Link
            href="/journal"
            className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
          >
            Trades ›
          </Link>
        </div>

        <div className="mt-3">
          {totalCheckedDays > 0 ? (
            <>
              <p className="kpi num text-[26px] leading-tight text-ink">
                {discipline.keptDays} of {totalCheckedDays} days
              </p>
              <p className="num mt-1.5 text-[12px] text-muted">
                Kept avg {formatSignedMoney(discipline.keptAvgPnl, currency, { compact: true })}
                {discipline.brokenDays > 0
                  ? ` · Broken ${discipline.brokenDays}d`
                  : ""}
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                —
              </p>
              <p className="mt-1 text-[12px] text-muted">
                {noTradeDaysCount > 0
                  ? `${noTradeDaysCount} rest ${noTradeDaysCount === 1 ? "day" : "days"} logged · no rule checks`
                  : "Log setup & risk checks on trades"}
              </p>
            </>
          )}
        </div>
      </section>
    </motion.div>
  );
}

const HEATMAP_WEEKDAYS = [
  { label: "Mon", dayIndex: 1 },
  { label: "Tue", dayIndex: 2 },
  { label: "Wed", dayIndex: 3 },
  { label: "Thu", dayIndex: 4 },
  { label: "Fri", dayIndex: 5 },
] as const;

export function FourWeekHeatmapCard({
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
  const heatmap = useMemo(() => computeFourWeekHeatmap(entries), [entries]);
  const strongestDay = useMemo(() => computeStrongestWeekday(entries, unit), [entries, unit]);
  const overallVal = unit === "r" ? heatmap.totalR : heatmap.totalPnl;

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
      className={cn("panel p-5", className)}
      aria-label="The last 4 weeks"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            The last 4 weeks
          </h2>
          <p className="num mt-0.5 text-[12px] text-muted">
            {heatmap.activeDays} active {heatmap.activeDays === 1 ? "day" : "days"}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={cn(
              "num inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-medium",
              heatmap.activeDays === 0
                ? "border-line bg-surface text-muted"
                : overallVal > 0
                  ? "border-profit/30 bg-profit/[0.08] text-profit"
                  : overallVal < 0
                    ? "border-loss/30 bg-loss/[0.08] text-loss"
                    : "border-line bg-raised text-ink",
            )}
          >
            {heatmap.activeDays === 0
              ? "No trades"
              : unit === "r"
                ? formatSignedR(heatmap.totalR)
                : formatSignedMoney(heatmap.totalPnl, currency, { compact: true })}
          </span>
          <Link
            href="/journal"
            className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
          >
            Trades ›
          </Link>
        </div>
      </div>

      {/* Header row */}
      <div className="grid grid-cols-[repeat(5,minmax(0,1fr))_68px] gap-2 pb-2 text-[11px] font-medium text-faint sm:grid-cols-[repeat(5,minmax(0,1fr))_80px]">
        {HEATMAP_WEEKDAYS.map((d) => {
          const isStrongest = strongestDay?.dayIndex === d.dayIndex;
          const summaryVal =
            strongestDay &&
            (unit === "r"
              ? formatSignedR(strongestDay.totalR)
              : formatSignedMoney(strongestDay.netPnl, currency, { compact: true }));
          return (
            <span
              key={d.label}
              title={
                isStrongest && strongestDay
                  ? `Strongest day · ${strongestDay.label} · ${summaryVal} · ${Math.round(strongestDay.winRate * 100)}% win (${strongestDay.trades}t)`
                  : undefined
              }
              className={cn(
                "group relative inline-flex items-center gap-1 px-1",
                isStrongest && "font-semibold text-gold-deep dark:text-gold",
              )}
            >
              <span>{d.label}</span>
              {isStrongest && strongestDay && summaryVal && (
                <StrongestDayMark
                  summaryVal={summaryVal}
                  winRate={strongestDay.winRate}
                  align="left"
                />
              )}
            </span>
          );
        })}
        <span className="px-1 text-right">Week</span>
      </div>

      {/* 4 weeks x (5 weekdays + Week total) */}
      <div className="space-y-2">
        {heatmap.weeks.map((week, wIdx) => {
          const weekTrades = week.reduce((s, c) => s + c.trades, 0);
          const weekVal = week.reduce((s, c) => s + (unit === "r" ? c.totalR : c.pnl), 0);

          return (
            <div
              key={wIdx}
              className="grid grid-cols-[repeat(5,minmax(0,1fr))_68px] gap-2 sm:grid-cols-[repeat(5,minmax(0,1fr))_80px]"
            >
              {week.map((cell) => {
                const val = unit === "r" ? cell.totalR : cell.pnl;
                const hasTrades = cell.trades > 0;
                const toneClass = !hasTrades
                  ? "border-line-soft/60 bg-canvas/40 text-faint"
                  : val > 0
                    ? "border-profit/25 bg-profit/[0.09] text-profit hover:border-profit/45"
                    : val < 0
                      ? "border-loss/25 bg-loss/[0.09] text-loss hover:border-loss/45"
                      : "border-line bg-ink/[0.04] text-ink hover:border-line-strong";

                return (
                  <Link
                    key={cell.date}
                    href={`/journal?date=${cell.date}`}
                    className={cn(
                      "flex min-h-[78px] flex-col justify-between rounded-[14px] border p-2.5 transition-colors sm:min-h-[88px]",
                      toneClass,
                    )}
                    title={`${cell.date} · ${cell.trades} ${cell.trades === 1 ? "trade" : "trades"}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="num text-[11px] leading-none opacity-70">
                        {cell.dayOfMonth}
                      </span>
                      {hasTrades && (
                        <span className="num text-[10px] leading-none opacity-60">
                          {cell.trades}t
                        </span>
                      )}
                    </div>
                    <span className="num truncate text-[12.5px] font-semibold leading-none sm:text-[13px]">
                      {!hasTrades
                        ? "—"
                        : unit === "r"
                          ? formatSignedR(cell.totalR)
                          : val === 0
                            ? formatMoney(0, currency)
                            : formatSignedMoney(cell.pnl, currency, { compact: true })}
                    </span>
                  </Link>
                );
              })}

              <div className="flex min-h-[78px] flex-col items-end justify-center rounded-[14px] px-1.5 text-right sm:min-h-[88px] sm:px-2">
                <span
                  className={cn(
                    "num text-[12.5px] font-semibold",
                    weekTrades === 0
                      ? "text-faint"
                      : weekVal > 0
                        ? "text-profit"
                        : weekVal < 0
                          ? "text-loss"
                          : "text-muted",
                  )}
                >
                  {weekTrades === 0
                    ? "—"
                    : unit === "r"
                      ? formatSignedR(weekVal)
                      : formatSignedMoney(weekVal, currency, { compact: true })}
                </span>
                {weekTrades > 0 && (
                  <span className="num mt-1 text-[10px] text-faint">
                    {weekTrades}t
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type {
  Challenge,
  CurrencyCode,
  JournalEntry,
  JournalSettings,
  NoTradeLog,
} from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import {
  computeDisciplineStats,
  computeHalfHourStats,
  computeHoldScatterStats,
  computeSlices,
  computeStats,
  type HalfHourBucket,
  type HoldScatterPoint,
  type SliceKind,
  type StatUnit,
} from "@/lib/stats";
import {
  computeEdgeScore,
  type EdgeScoreMetric,
  type EdgeScoreMetricKey,
  type EdgeScoreResult,
} from "@/lib/edge-score";
import { runMonteCarlo } from "@/lib/lab/monte-carlo";
import { resolveReplayStrategy } from "@/lib/strategies";
import { fmtDay } from "@/components/lab/lab-model";
import { formatDateMedium, formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { EquityCurve, type CurvePoint } from "@/components/charts/equity-curve";
import { FirmBadge } from "@/components/ui/firm-badge";
import {
  CalendarDays,
  IconWrap,
  InsightChip,
  InsightHeroCard,
  InsightHeroStatBox,
  InsightIconCircle,
  InsightSectionCard,
  InsightSectionHeader,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Zap,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DONUT_OPACITIES = [1, 0.72, 0.48, 0.3, 0.18];

const HOLD_BUCKETS = [
  { id: "lt5", label: "<5m", min: 0, max: 5 },
  { id: "5to15", label: "5–15m", min: 5, max: 15 },
  { id: "15to30", label: "15–30m", min: 15, max: 30 },
  { id: "30to60", label: "30–60m", min: 30, max: 60 },
  { id: "60plus", label: "1h+", min: 60, max: Infinity },
] as const;

function fmtR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

function moneyTone(v: number): string {
  if (v > 0) return "text-profit";
  if (v < 0) return "text-loss";
  return "text-muted";
}

function formatHoldLabel(mins: number): string {
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return `${SHORT_MONTHS[m - 1] ?? ""} ${d}, ${y}`;
}

/* ------------------------------------------------------------------ */
/*  Count-up-once hook (animates smoothly once on mount, honors PRM)   */
/* ------------------------------------------------------------------ */

function useCountUpOnce(target: number, durationMs = 680): number {
  const reduce = useReducedMotion();
  const hasAnimatedRef = useRef(false);
  const [display, setDisplay] = useState<number>(() => (reduce ? target : 0));

  useEffect(() => {
    if (reduce || !Number.isFinite(target)) {
      hasAnimatedRef.current = true;
      setDisplay(target);
      return;
    }
    if (hasAnimatedRef.current) {
      setDisplay(target);
      return;
    }
    hasAnimatedRef.current = true;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(target * eased);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(target);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, reduce]);

  return display;
}

/* ------------------------------------------------------------------ */
/*  Compact Vector Icons (gold / violet / blue / teal circles)         */
/* ------------------------------------------------------------------ */

const IconClock = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15.5 14" />
  </IconWrap>
);

const IconScale = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 3v18" />
    <path d="M5 7h14" />
    <path d="M5 7 3 13a3 3 0 0 0 6 0L7 7" />
    <path d="M17 7l-2 6a3 3 0 0 0 6 0l-2-6" />
  </IconWrap>
);

const IconTrend = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
    <polyline points="16 7 22 7 22 13" />
  </IconWrap>
);

const IconSunrise = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 3v4" />
    <path d="m4.9 10.9 1.4 1.4" />
    <path d="M2 18h20" />
    <path d="m19.1 10.9-1.4 1.4" />
    <path d="M8 18a4 4 0 0 1 8 0" />
  </IconWrap>
);

const IconHourglass = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M5 3h14" />
    <path d="M5 21h14" />
    <path d="M7 3v4l5 5 5-5V3" />
    <path d="M7 21v-4l5-5 5 5v4" />
  </IconWrap>
);

const IconArrows = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M7 17V7" />
    <path d="m4 10 3-3 3 3" />
    <path d="M17 7v10" />
    <path d="m14 14 3 3 3-3" />
  </IconWrap>
);

const IconBars = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M5 20V12" />
    <path d="M12 20V5" />
    <path d="M19 20V9" />
  </IconWrap>
);

const IconPie = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M21.2 15.9A10 10 0 1 1 8 2.8" />
    <path d="M22 12A10 10 0 0 0 12 2v10z" />
  </IconWrap>
);

const IconGrid = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </IconWrap>
);

const IconActivity = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </IconWrap>
);

const IconLayers = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 12 12 17 22 12" />
    <polyline points="2 17 12 22 22 17" />
  </IconWrap>
);

const IconPlay = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polygon points="6 4 20 12 6 20 6 4" />
  </IconWrap>
);

const IconChevronDown = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m6 9 6 6 6-6" />
  </IconWrap>
);

function factorIconAndTone(key: EdgeScoreMetricKey): { icon: ReactNode; tone: InsightTone } {
  switch (key) {
    case "profitFactor":
      return { icon: <Zap className="h-3.5 w-3.5" />, tone: "gold" };
    case "avgWinLoss":
      return { icon: <IconScale className="h-3.5 w-3.5" />, tone: "teal" };
    case "maxDrawdown":
      return { icon: <ShieldCheck className="h-3.5 w-3.5" />, tone: "blue" };
    case "winRate":
      return { icon: <Target className="h-3.5 w-3.5" />, tone: "violet" };
    case "recoveryFactor":
      return { icon: <IconTrend className="h-3.5 w-3.5" />, tone: "gold" };
    case "consistency":
      return { icon: <Sparkles className="h-3.5 w-3.5" />, tone: "teal" };
  }
}

/* ------------------------------------------------------------------ */
/*  Gold Ring (Score Ring, Win-Rate Ring, Pass Odds Ring)              */
/* ------------------------------------------------------------------ */

function GoldRing({
  value,
  label,
  size = 40,
  stroke = 3.2,
  dimmed = false,
  textClassName,
  className,
}: {
  value: number; // 0..100
  label: string;
  size?: number;
  stroke?: number;
  dimmed?: boolean;
  textClassName?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dashOffset = c * (1 - clamped / 100);

  return (
    <div
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track-bg)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--gold-strong)"
          strokeOpacity={dimmed ? 0.45 : 1}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? false : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: reduce ? 0 : 0.65, ease: IOS_EASE }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span
        className={cn(
          "num absolute font-semibold leading-none",
          textClassName ?? (size >= 64 ? "text-[18px]" : size >= 52 ? "text-[14px]" : "text-[10.5px]"),
          dimmed ? "text-muted" : "text-ink",
        )}
      >
        {label}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Section 2: Edge Score Gold Radar with Exact Score in Gold Ring     */
/* ------------------------------------------------------------------ */

function OverviewEdgeRadar({
  result,
  hoveredKey,
}: {
  result: EdgeScoreResult;
  hoveredKey: EdgeScoreMetricKey | null;
}) {
  const reduce = useReducedMotion();
  const animatedScore = useCountUpOnce(result.score, 680);
  const metrics = result.metrics;
  const count = metrics.length || 6;
  const cx = 148;
  const cy = 132;
  const maxR = 96;
  const rings = [0.25, 0.5, 0.75, 1];

  const pointAt = (idx: number, ratio: number): [number, number] => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
    return [cx + Math.cos(angle) * maxR * ratio, cy + Math.sin(angle) * maxR * ratio];
  };

  const polyPoints = (ratio: number) =>
    Array.from({ length: count }, (_, i) => pointAt(i, ratio).map((v) => v.toFixed(1)).join(",")).join(" ");

  const dataCoords = metrics.map((m, i) => pointAt(i, Math.max(0.12, m.score / 100)));
  const dataPoints = dataCoords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

  return (
    <div className="relative flex flex-1 items-center justify-center py-2">
      <svg
        viewBox="0 0 296 264"
        className="h-[246px] w-full max-w-[304px] overflow-visible"
        role="img"
        aria-label={`Edge Score ${result.score.toFixed(1)} out of 100`}
      >
        {rings.map((r) => (
          <polygon
            key={r}
            points={polyPoints(r)}
            fill="none"
            stroke="var(--line)"
            strokeOpacity={r === 1 ? 0.75 : 0.45}
            strokeWidth={1}
          />
        ))}

        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, 1);
          const isHot = hoveredKey === m.key;
          return (
            <line
              key={m.key}
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke={isHot ? "var(--gold-strong)" : "var(--line)"}
              strokeOpacity={isHot ? 0.9 : 0.5}
              strokeWidth={isHot ? 1.5 : 1}
            />
          );
        })}

        <motion.polygon
          points={dataPoints}
          fill="var(--gold-strong)"
          fillOpacity={result.isReliable ? 0.18 : 0.1}
          stroke="var(--gold-strong)"
          strokeWidth={2}
          strokeLinejoin="round"
          initial={reduce ? false : { opacity: 0, scale: 0.86 }}
          animate={{ opacity: 1, scale: 1 }}
          style={{ transformOrigin: `${cx}px ${cy}px` }}
          transition={{ duration: reduce ? 0 : 0.5, ease: IOS_EASE }}
        />

        {metrics.map((m, i) => {
          const [x, y] = dataCoords[i]!;
          const isHot = hoveredKey === m.key;
          return (
            <circle
              key={m.key}
              cx={x}
              cy={y}
              r={isHot ? 4.5 : 3}
              fill="var(--gold-strong)"
              stroke="var(--surface)"
              strokeWidth={1.5}
            />
          );
        })}

        {metrics.map((m, i) => {
          const [lx, ly] = pointAt(i, 1.2);
          const isHot = hoveredKey === m.key;
          const anchor =
            Math.abs(lx - cx) < 10 ? "middle" : lx > cx ? "start" : "end";
          return (
            <text
              key={m.key}
              x={lx}
              y={ly + 3.5}
              textAnchor={anchor}
              fill={isHot ? "var(--gold)" : "var(--muted)"}
              fontSize={11}
              fontWeight={isHot ? 700 : 600}
              fontFamily="var(--font-sans)"
            >
              {m.shortLabel}
            </text>
          );
        })}

        <circle
          cx={cx}
          cy={cy}
          r={38}
          fill="var(--surface)"
          stroke="var(--line-soft)"
          strokeWidth={1}
        />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <GoldRing
          value={result.score}
          label={animatedScore.toFixed(1)}
          size={68}
          stroke={4.5}
          dimmed={!result.isReliable}
          textClassName="text-[18px]"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Section 4A: Profit-Only Gold Donut (Losing slices never drawn!)    */
/* ------------------------------------------------------------------ */

interface ProfitDonutItem {
  key: string;
  label: string;
  value: number;
  trades: number;
  winRate: number;
}

function ProfitOnlyDonut({
  winningSlices,
  formatVal,
}: {
  winningSlices: ProfitDonutItem[];
  formatVal: (v: number) => string;
}) {
  const reduce = useReducedMotion();
  const size = 172;
  const stroke = 17;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  const total = winningSlices.reduce((sum, s) => sum + s.value, 0);
  const best = winningSlices[0] ?? null;

  let offset = 0;
  const segments = winningSlices.slice(0, 6).map((s, idx) => {
    const share = total > 0 ? s.value / total : 0;
    const len = share * c;
    const seg = {
      key: s.key,
      len,
      offset,
      opacity: DONUT_OPACITIES[idx % DONUT_OPACITIES.length]!,
    };
    offset += len;
    return seg;
  });

  return (
    <div className="relative mx-auto my-2 grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track-bg)"
          strokeWidth={stroke}
        />
        {segments.map((seg, idx) => (
          <motion.circle
            key={seg.key}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--gold-strong)"
            strokeOpacity={seg.opacity}
            strokeWidth={stroke}
            strokeDasharray={`${Math.max(0, seg.len - 2)} ${c}`}
            strokeDashoffset={-seg.offset}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduce ? 0 : 0.42, delay: reduce ? 0 : 0.05 * idx, ease: IOS_EASE }}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ))}
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
        {best ? (
          <>
            <span className="max-w-[106px] truncate text-[13px] font-semibold leading-tight text-ink">
              {best.label.replace(/\s*\([^)]*\)\s*/g, "").trim() || best.label}
            </span>
            <span className="num mt-0.5 text-[12.5px] font-semibold text-profit">
              {formatVal(best.value)}
            </span>
          </>
        ) : (
          <span className="text-[12px] font-medium text-faint">No profit</span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Section 5: Collapsible Hold Time Scatter (Fixed Inline Readout)    */
/* ------------------------------------------------------------------ */

function HoldScatterPlot({
  points,
  unit,
  currency,
}: {
  points: HoldScatterPoint[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const plotPoints = useMemo(() => {
    if (unit === "r") {
      return points.filter((p): p is HoldScatterPoint & { rr: number } => p.rr !== null);
    }
    return points;
  }, [points, unit]);

  const layout = useMemo(() => {
    const W = 680;
    const H = 200;
    const padL = 52;
    const padR = 16;
    const padT = 14;
    const padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxHold = Math.max(60, ...plotPoints.map((p) => p.holdMin));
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
        ? [0, 10, 20, 30, 40, 50, 60]
        : [0, 20, Math.round(maxHold * 0.5), Math.round(maxHold * 0.75), Math.round(maxHold)];
    return { W, H, padL, padR, padT, padB, maxHold, yMin, yMax, toX, toY, xTicks };
  }, [plotPoints, unit]);

  const active = activeIdx != null ? plotPoints[activeIdx] ?? null : null;
  const zeroY = layout.toY(0);
  const split20X = layout.toX(20);

  if (plotPoints.length === 0) {
    return (
      <div className="mt-4 rounded-[16px] border border-dashed border-line-soft px-4 py-8 text-center text-[13px] text-faint">
        No timed trades available.
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-4">
      <svg
        viewBox={`0 0 ${layout.W} ${layout.H}`}
        className="block h-[200px] w-full overflow-visible"
        role="img"
        aria-label="Scatter plot of trade hold time versus P&L"
        onMouseLeave={() => setActiveIdx(null)}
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

        <line
          x1={split20X}
          x2={split20X}
          y1={layout.padT}
          y2={layout.H - layout.padB}
          stroke="var(--gold-strong)"
          strokeOpacity={0.45}
          strokeWidth={1}
          strokeDasharray="3 3"
        />
        <text x={split20X + 4} y={layout.padT + 10} className="num fill-gold text-[10px]">
          20m
        </text>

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

        {plotPoints.map((pt, i) => {
          const cx = layout.toX(pt.holdMin);
          const yVal = unit === "r" ? (pt.rr ?? 0) : pt.pnl;
          const cy = layout.toY(yVal);
          const isHot = activeIdx === i;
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
              r={isHot ? 5.5 : 3.5}
              fill={fill}
              fillOpacity={isHot ? 1 : 0.78}
              stroke={isHot ? "var(--gold-strong)" : "var(--surface)"}
              strokeWidth={isHot ? 1.8 : 0.75}
              className="cursor-pointer transition-[r,fill-opacity] duration-150"
              onMouseEnter={() => setActiveIdx(i)}
              onClick={() => setActiveIdx((prev) => (prev === i ? null : i))}
            />
          );
        })}
      </svg>

      {/* Fixed inline readout line (no floating popup) */}
      <div className="num mt-2 flex min-h-[20px] items-center justify-between gap-2 border-t border-line-soft/70 pt-2 text-[11.5px]">
        {active ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{active.symbol}</span>
            <span className="text-faint">·</span>
            <span className="text-muted">{formatDayLabel(active.date)}</span>
            <span className="text-faint">·</span>
            <span className="text-muted">{formatHoldLabel(active.holdMin)}</span>
            <span className="text-faint">·</span>
            <span className={cn("font-semibold", moneyTone(unit === "r" ? (active.rr ?? 0) : active.pnl))}>
              {unit === "r"
                ? fmtR(active.rr ?? 0)
                : formatSignedMoney(active.pnl, currency)}
            </span>
          </div>
        ) : (
          <span className="text-faint">
            Hover any trade dot to inspect symbol, hold time, and result · {plotPoints.length} trades
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Section 7: Daily P&L Full-Year Calendar (Same Style as Discipline) */
/* ------------------------------------------------------------------ */

interface PnlCalendarDay {
  date: string;
  weekday: number; // 0=Sun..6=Sat
  isFuture: boolean;
  isToday: boolean;
  trades: number;
  pnl: number | null;
  level: 0 | 1 | 2 | 3 | 4; // magnitude intensity 1..4
}

interface PnlCalendarGrid {
  weeks: (PnlCalendarDay | null)[][];
  monthLabels: (string | null)[];
}

function buildPnlCalendarDays(
  dailyMap: Map<string, { pnl: number; trades: number }>,
  year: number,
  todayKey: string,
): PnlCalendarDay[] {
  const days: PnlCalendarDay[] = [];
  const absVals: number[] = [];
  for (const [date, info] of dailyMap.entries()) {
    if (date.startsWith(`${year}-`) && info.pnl !== 0) {
      absVals.push(Math.abs(info.pnl));
    }
  }
  absVals.sort((a, b) => a - b);
  const q = (p: number) =>
    absVals.length === 0 ? 0 : absVals[Math.min(absVals.length - 1, Math.floor(absVals.length * p))]!;
  const t1 = q(0.25);
  const t2 = q(0.55);
  const t3 = q(0.8);

  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const dateKey = `${yyyy}-${mm}-${dd}`;
    const info = dailyMap.get(dateKey);
    const isFuture = dateKey > todayKey;
    const isToday = dateKey === todayKey;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (info && info.trades > 0) {
      const mag = Math.abs(info.pnl);
      if (mag === 0) level = 1;
      else if (mag >= t3 && t3 > 0) level = 4;
      else if (mag >= t2 && t2 > 0) level = 3;
      else if (mag >= t1 && t1 > 0) level = 2;
      else level = 1;
    }

    days.push({
      date: dateKey,
      weekday: d.getUTCDay(),
      isFuture,
      isToday,
      trades: info?.trades ?? 0,
      pnl: info ? info.pnl : null,
      level,
    });
  }
  return days;
}

function buildPnlCalendarGrid(days: PnlCalendarDay[]): PnlCalendarGrid {
  if (days.length === 0) return { weeks: [], monthLabels: [] };
  const firstMonIdx = (days[0]!.weekday + 6) % 7;
  const padded: (PnlCalendarDay | null)[] = [];
  for (let i = 0; i < firstMonIdx; i++) padded.push(null);
  for (const d of days) padded.push(d);
  while (padded.length % 7 !== 0) padded.push(null);

  const weeks: (PnlCalendarDay | null)[][] = [];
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

function pnlCellClass(day: PnlCalendarDay): string {
  if (day.isFuture) {
    return "border border-dashed border-line-soft/75 bg-transparent opacity-45";
  }
  if (day.trades === 0 || day.pnl === null) {
    return "border border-line-soft bg-transparent";
  }
  if (day.pnl > 0) {
    if (day.level === 4) return "border border-profit bg-profit";
    if (day.level === 3) return "border border-profit/70 bg-profit/70";
    if (day.level === 2) return "border border-profit/45 bg-profit/45";
    return "border border-profit/30 bg-profit/25";
  }
  if (day.pnl < 0) {
    if (day.level === 4) return "border border-loss bg-loss";
    if (day.level === 3) return "border border-loss/70 bg-loss/70";
    if (day.level === 2) return "border border-loss/45 bg-loss/45";
    return "border border-loss/30 bg-loss/25";
  }
  return "border border-line bg-ink/[0.12]";
}

function PnlCalendarBand({
  grid,
  selectedDate,
  onHover,
  onSelect,
  gapClass,
  cellRadiusClass,
}: {
  grid: PnlCalendarGrid;
  selectedDate: string | null;
  onHover: (day: PnlCalendarDay | null) => void;
  onSelect: (day: PnlCalendarDay) => void;
  gapClass: string;
  cellRadiusClass: string;
}) {
  const colCount = grid.weeks.length;
  if (colCount === 0) return null;

  return (
    <div className="w-full" onMouseLeave={() => onHover(null)}>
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
                    onClick={() => onSelect(day)}
                    aria-label={`${formatDayLabel(day.date)}: ${
                      day.isFuture
                        ? "future day"
                        : day.trades > 0
                          ? `${day.trades} trades`
                          : "no trades"
                    }`}
                    className={cn(
                      "disc-cal-cell relative aspect-square w-full outline-none",
                      cellRadiusClass,
                      pnlCellClass(day),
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

/* ------------------------------------------------------------------ */
/*  Breakdown Tab Config (Primary Icon Chips + Extras under "More")    */
/* ------------------------------------------------------------------ */

const PRIMARY_BREAKDOWN_SLICES: { id: SliceKind; label: string; icon: ReactNode }[] = [
  { id: "day", label: "Day", icon: <CalendarDays className="h-3.5 w-3.5" /> },
  { id: "session", label: "Session", icon: <IconSunrise className="h-3.5 w-3.5" /> },
  { id: "time", label: "Time", icon: <IconClock className="h-3.5 w-3.5" /> },
  { id: "symbol", label: "Symbol", icon: <IconBars className="h-3.5 w-3.5" /> },
  { id: "side", label: "Side", icon: <IconArrows className="h-3.5 w-3.5" /> },
];

const MORE_BREAKDOWN_SLICES: { id: SliceKind; label: string; icon: ReactNode }[] = [
  { id: "frequency", label: "Frequency", icon: <IconActivity className="h-3.5 w-3.5" /> },
  { id: "hold", label: "Hold time", icon: <IconHourglass className="h-3.5 w-3.5" /> },
  { id: "size", label: "Size", icon: <IconScale className="h-3.5 w-3.5" /> },
  { id: "month", label: "Month", icon: <IconGrid className="h-3.5 w-3.5" /> },
  { id: "weekOfMonth", label: "Week of month", icon: <IconLayers className="h-3.5 w-3.5" /> },
];

const MONEY_DONUT_TABS: { id: "session" | "symbol" | "side"; label: string; icon: ReactNode }[] = [
  { id: "session", label: "Session", icon: <IconSunrise className="h-3.5 w-3.5" /> },
  { id: "symbol", label: "Symbol", icon: <IconBars className="h-3.5 w-3.5" /> },
  { id: "side", label: "Side", icon: <IconArrows className="h-3.5 w-3.5" /> },
];

/* ------------------------------------------------------------------ */
/*  Main View: Analytics > Overview                                    */
/* ------------------------------------------------------------------ */

export function OverviewView({
  entries,
  settings,
  unit,
  challenge,
  dayLogs,
  replaySessions,
}: {
  entries: JournalEntry[];
  settings: JournalSettings;
  unit: StatUnit;
  challenge: Challenge | null;
  dayLogs: NoTradeLog[];
  replaySessions: BacktestSessionSummary[];
}) {
  const { startingEquity, currency } = settings;
  const playbook = settings.playbook ?? [];
  const reduce = useReducedMotion();

  // Interactive states
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [hoveredFactor, setHoveredFactor] = useState<EdgeScoreMetricKey | null>(null);
  const [moneyTab, setMoneyTab] = useState<"session" | "symbol" | "side">("session");
  const [showScatter, setShowScatter] = useState(false);
  const [breakdownSlice, setBreakdownSlice] = useState<SliceKind>("day");
  const [moreOpen, setMoreOpen] = useState(false);
  const [hoveredCalDay, setHoveredCalDay] = useState<PnlCalendarDay | null>(null);
  const [selectedCalDate, setSelectedCalDate] = useState<string | null>(null);
  const [touchOpenId, setTouchOpenId] = useState<string | null>(null);

  // Close touch-opened cards on outside tap or Escape
  useEffect(() => {
    if (!touchOpenId && !moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (touchOpenId && target?.closest("[data-ov-reveal]")?.getAttribute("data-ov-reveal") !== touchOpenId) {
        setTouchOpenId(null);
      }
      if (moreOpen && !target?.closest("[data-ov-more]")) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTouchOpenId(null);
        setMoreOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [touchOpenId, moreOpen]);

  const handleTouchToggle = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
      setTouchOpenId((cur) => (cur === id ? null : id));
    }
  };

  /* ---- Core Calculations (100% existing math, untouched) ---- */

  const stats = useMemo(
    () => computeStats(entries, settings),
    [entries, settings],
  );

  const maxDrawdownUsd = useMemo(() => {
    let peak = startingEquity;
    let maxDd = 0;
    for (const pt of stats.equityCurve) {
      if (pt.equity > peak) peak = pt.equity;
      const dd = peak - pt.equity;
      if (dd > maxDd) maxDd = dd;
    }
    return maxDd;
  }, [stats.equityCurve, startingEquity]);

  const edgeScore = useMemo(
    () => computeEdgeScore(entries, { startingBalance: startingEquity }),
    [entries, startingEquity],
  );

  const weakestFactorKey = useMemo<EdgeScoreMetricKey | null>(() => {
    if (edgeScore.metrics.length === 0) return null;
    let worst = edgeScore.metrics[0]!;
    for (const m of edgeScore.metrics) {
      if (m.score < worst.score) worst = m;
    }
    return worst.key;
  }, [edgeScore.metrics]);

  // Hero stat values (from exact existing computations)
  const metricByKey = useMemo(() => {
    const map = new Map<EdgeScoreMetricKey, EdgeScoreMetric>();
    for (const m of edgeScore.metrics) map.set(m.key, m);
    return map;
  }, [edgeScore.metrics]);

  const animatedNetPnl = useCountUpOnce(stats.totalPnl, 720);
  const animatedEdgeHero = useCountUpOnce(edgeScore.score, 680);

  const heroCurvePoints = useMemo<CurvePoint[]>(() => {
    if (stats.equityCurve.length === 0) return [];
    const base = startingEquity;
    return stats.equityCurve.map((pt, idx) => ({
      date: pt.date,
      equity: pt.equity - base,
      pnl: pt.pnl,
      kind: idx === 0 ? "start" : "day",
    }));
  }, [stats.equityCurve, startingEquity]);

  const scrubbedHeroPoint =
    scrubIdx != null && scrubIdx >= 0 && scrubIdx < heroCurvePoints.length
      ? heroCurvePoints[scrubIdx]!
      : null;

  // Section 3: Pass odds (exact Monte Carlo from WorthKnowingRow)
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

  // Section 3: Best day (exact computeSlices(entries, "day"))
  const bestDaySlice = useMemo(() => {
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
    return val > 0 ? top : null;
  }, [entries, unit]);

  // Section 3: Rules kept (exact computeDisciplineStats)
  const discipline = useMemo(() => computeDisciplineStats(entries), [entries]);
  const totalCheckedDays = discipline.keptDays + discipline.brokenDays;
  const rulesKeptPct = totalCheckedDays > 0 ? (discipline.keptDays / totalCheckedDays) * 100 : 0;

  // Section 4A: "When you make money" donut (positive slices in donut, losing slices listed separately)
  const moneySlices = useMemo(() => {
    const raw = computeSlices(entries, moneyTab);
    const items: ProfitDonutItem[] = raw.map((r) => ({
      key: r.key,
      label: r.label,
      value: unit === "r" ? r.totalR : r.netPnl,
      trades: r.trades,
      winRate: r.winRate,
    }));
    const winning = items.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
    const losing = items.filter((s) => s.value < 0).sort((a, b) => a.value - b.value);
    return { winning, losing };
  }, [entries, moneyTab, unit]);

  // Section 4B: Half-hour time tiles
  const halfHourBuckets = useMemo(() => computeHalfHourStats(entries), [entries]);
  const halfHourMeta = useMemo(() => {
    let maxAbs = 0;
    let best: HalfHourBucket | null = null;
    for (const b of halfHourBuckets) {
      const v = unit === "r" ? b.totalR : b.netPnl;
      if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      if (!best || v > (unit === "r" ? best.totalR : best.netPnl)) best = b;
    }
    return { maxAbs: Math.max(maxAbs, 1), best };
  }, [halfHourBuckets, unit]);

  // Section 5: Hold time 5 tiles + scatter
  const holdScatter = useMemo(() => computeHoldScatterStats(entries), [entries]);
  const holdSummary = useMemo(() => {
    const pts = holdScatter.points;
    const buckets = HOLD_BUCKETS.map((b) => {
      const inB = pts.filter((p) => p.holdMin >= b.min && p.holdMin < b.max);
      const netPnl = inB.reduce((s, p) => s + p.pnl, 0);
      const totalR = inB.reduce((s, p) => s + (p.rr ?? 0), 0);
      const bWins = inB.filter((p) => p.isWin === true).length;
      const bDecided = inB.filter((p) => p.isWin !== null).length;
      const avgHold =
        inB.length > 0 ? inB.reduce((s, p) => s + p.holdMin, 0) / inB.length : null;
      return {
        ...b,
        trades: inB.length,
        netPnl,
        totalR,
        winRate: bDecided > 0 ? bWins / bDecided : 0,
        avgHold,
      };
    });
    let bestId: string | null = null;
    let bestVal = 0;
    for (const b of buckets) {
      const v = unit === "r" ? b.totalR : b.netPnl;
      if (b.trades > 0 && v > bestVal) {
        bestVal = v;
        bestId = b.id;
      }
    }
    return { buckets, bestId, count: pts.length };
  }, [holdScatter.points, unit]);

  // Section 6: Breakdown tiles
  const breakdownRows = useMemo(() => {
    const raw = computeSlices(entries, breakdownSlice);
    return [...raw].sort((a, b) => {
      const va = unit === "r" ? a.totalR : a.netPnl;
      const vb = unit === "r" ? b.totalR : b.netPnl;
      return vb - va;
    });
  }, [entries, breakdownSlice, unit]);

  const bestBreakdownKey = useMemo(() => {
    const top = breakdownRows[0];
    if (!top) return null;
    const v = unit === "r" ? top.totalR : top.netPnl;
    return v > 0 ? top.key : null;
  }, [breakdownRows, unit]);

  const activeMoreOption = MORE_BREAKDOWN_SLICES.find((o) => o.id === breakdownSlice) ?? null;

  // Section 7: Daily P&L full-year calendar
  const { dailyMap, availableYears, defaultYear, todayKey } = useMemo(() => {
    const map = new Map<string, { pnl: number; trades: number }>();
    const yearsSet = new Set<number>();
    let latestDate = "";
    for (const e of entries) {
      if (!e.date) continue;
      if (e.date > latestDate) latestDate = e.date;
      const y = Number(e.date.slice(0, 4));
      if (Number.isInteger(y) && y > 2000) yearsSet.add(y);
      const cur = map.get(e.date) ?? { pnl: 0, trades: 0 };
      cur.pnl += e.pnl;
      cur.trades += 1;
      map.set(e.date, cur);
    }
    const now = new Date();
    const realToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const anchorToday = latestDate && latestDate > realToday ? latestDate : realToday;
    const years = [...yearsSet].sort((a, b) => a - b);
    const defYear = years.length > 0 ? years[years.length - 1]! : now.getFullYear();
    return {
      dailyMap: map,
      availableYears: years,
      defaultYear: defYear,
      todayKey: anchorToday,
    };
  }, [entries]);

  const [calYear, setCalYear] = useState<number>(defaultYear);
  useEffect(() => {
    setCalYear(defaultYear);
    setHoveredCalDay(null);
    setSelectedCalDate(null);
  }, [defaultYear]);

  const calMinYear = Math.min(defaultYear - 2, ...(availableYears.length ? availableYears : [defaultYear]));
  const calMaxYear = Math.max(defaultYear, Number(todayKey.slice(0, 4)) || defaultYear);

  const calDays = useMemo(
    () => buildPnlCalendarDays(dailyMap, calYear, todayKey),
    [dailyMap, calYear, todayKey],
  );
  const calFullGrid = useMemo(() => buildPnlCalendarGrid(calDays), [calDays]);
  const calFirstHalf = useMemo(
    () => buildPnlCalendarGrid(calDays.filter((d) => Number(d.date.slice(5, 7)) <= 6)),
    [calDays],
  );
  const calSecondHalf = useMemo(
    () => buildPnlCalendarGrid(calDays.filter((d) => Number(d.date.slice(5, 7)) >= 7)),
    [calDays],
  );

  const calYearStats = useMemo(() => {
    let sessions = 0;
    let net = 0;
    for (const d of calDays) {
      if (d.trades > 0 && d.pnl !== null) {
        sessions += 1;
        net += d.pnl;
      }
    }
    return { sessions, net };
  }, [calDays]);

  const activeCalDay =
    hoveredCalDay ?? (selectedCalDate ? calDays.find((d) => d.date === selectedCalDate) ?? null : null);

  // Section 8: Top 3 Backtest replays
  const topReplays = useMemo(() => replaySessions.slice(0, 3), [replaySessions]);

  const fmtVal = (v: number, compact = true) => {
    if (unit === "r") return fmtR(v);
    if (v === 0) return formatMoney(0, currency);
    return formatSignedMoney(v, currency, compact ? { compact: Math.abs(v) >= 1000 } : undefined);
  };

  return (
    <div className="space-y-5">
      {/* ============================================================ */}
      {/* 1. HERO: Large Net P&L + Gold Equity Curve + 4 Stat Boxes    */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: IOS_EASE }}
      >
        <InsightHeroCard>
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
            {/* Left: Large Net P&L + 4 Stat Boxes */}
            <div className="flex flex-col justify-between gap-5 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="disc-caps text-[11px] font-semibold text-gold">
                    Net P&amp;L
                  </span>
                  <InsightChip tone="gold">
                    {stats.tradeCount} trades · {stats.tradingDays}d
                  </InsightChip>
                </div>

                <p
                  className={cn(
                    "num mt-2 font-display text-[36px] font-semibold leading-none tracking-[-0.03em] sm:text-[42px]",
                    moneyTone(stats.totalPnl),
                  )}
                >
                  {stats.totalPnl === 0
                    ? formatMoney(0, currency)
                    : formatSignedMoney(animatedNetPnl, currency)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <InsightHeroStatBox
                  label="Win rate"
                  value={metricByKey.get("winRate")?.rawDisplay ?? `${Math.round(stats.winRate * 100)}%`}
                  icon={<Target className="h-3.5 w-3.5" />}
                  iconTone="teal"
                />
                <InsightHeroStatBox
                  label="Profit factor"
                  value={metricByKey.get("profitFactor")?.rawDisplay ?? "—"}
                  icon={<Zap className="h-3.5 w-3.5" />}
                  iconTone="gold"
                />
                <InsightHeroStatBox
                  label="Max drawdown"
                  value={
                    maxDrawdownUsd > 0
                      ? formatSignedMoney(-maxDrawdownUsd, currency, {
                          compact: maxDrawdownUsd >= 10000,
                        })
                      : formatMoney(0, currency)
                  }
                  valueTone={maxDrawdownUsd > 0 ? "bad" : "neutral"}
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  iconTone="blue"
                />
                <InsightHeroStatBox
                  label="Edge score"
                  value={animatedEdgeHero.toFixed(1)}
                  highlight
                  valueTone="gold"
                  icon={<Sparkles className="h-3.5 w-3.5" />}
                  iconTone="violet"
                />
              </div>
            </div>

            {/* Right: Gold Equity Curve (no floating popup; inline readout above) */}
            <div className="flex flex-col justify-between rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-3.5 lg:col-span-6">
              <div className="flex items-center justify-between gap-2 px-1 text-[12px]">
                <span className="font-semibold text-ink">
                  {scrubbedHeroPoint
                    ? scrubbedHeroPoint.kind === "start"
                      ? "Start"
                      : formatDateMedium(scrubbedHeroPoint.date)
                    : "Equity curve"}
                </span>
                <span
                  className={cn(
                    "num font-semibold",
                    scrubbedHeroPoint
                      ? moneyTone(scrubbedHeroPoint.equity)
                      : moneyTone(stats.totalPnl),
                  )}
                >
                  {scrubbedHeroPoint
                    ? formatSignedMoney(scrubbedHeroPoint.equity, currency)
                    : formatSignedMoney(stats.totalPnl, currency)}
                </span>
              </div>

              <EquityCurve
                points={heroCurvePoints}
                currency={currency}
                unit="currency"
                tone="gold"
                baselineLabel={formatMoney(0, currency, { compact: true })}
                emptyLabel="Log trades to plot your equity curve."
                rangeKey={`ov-hero:${stats.tradeCount}:${stats.totalPnl.toFixed(0)}`}
                onScrub={setScrubIdx}
                hideScrubChip
                className="h-[196px] sm:h-[214px]"
              />
            </div>
          </div>
        </InsightHeroCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 2. EDGE SCORE: Radar + Gold Ring | 6 Factor Tiles ("Fix next") */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.04, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<Sparkles className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Edge score"
            right={<InsightChip tone="gold">{edgeScore.tier}</InsightChip>}
          />

          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
            {/* Left: Radar with 75.3 in a gold ring */}
            <div className="flex flex-col justify-center rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-4">
              <OverviewEdgeRadar result={edgeScore} hoveredKey={hoveredFactor} />
            </div>

            {/* Right: Six factor tiles (icon + value + small ring; weakest marked "Fix next") */}
            <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3">
              {edgeScore.metrics.map((metric) => {
                const { icon, tone } = factorIconAndTone(metric.key);
                const isWeakest = weakestFactorKey === metric.key;
                const tileId = `ov-factor:${metric.key}`;
                const isTouchOpen = touchOpenId === tileId;

                return (
                  <div
                    key={metric.key}
                    tabIndex={0}
                    role="group"
                    aria-label={`${metric.label}: ${metric.rawDisplay}, score ${metric.score}`}
                    data-ov-reveal={tileId}
                    data-open={isTouchOpen ? "true" : undefined}
                    onMouseEnter={() => setHoveredFactor(metric.key)}
                    onMouseLeave={() => setHoveredFactor((cur) => (cur === metric.key ? null : cur))}
                    onFocus={() => setHoveredFactor(metric.key)}
                    onBlur={() => setHoveredFactor((cur) => (cur === metric.key ? null : cur))}
                    onClick={() => handleTouchToggle(tileId)}
                    className={cn(
                      "disc-reveal flex h-full cursor-default flex-col justify-between rounded-[18px] border bg-[var(--inset-bg)] p-3.5 outline-none",
                      isWeakest ? "border-gold/55" : "border-[var(--inset-border)]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="disc-caps block text-[10px] font-medium leading-snug text-faint sm:text-[10.5px]">
                          {metric.label}
                        </span>
                        {isWeakest && (
                          <InsightChip tone="gold" className="mt-1.5 px-2 py-0.5 text-[10px]">
                            Fix next
                          </InsightChip>
                        )}
                      </div>
                      <InsightIconCircle tone={tone} size="sm" className="shrink-0">
                        {icon}
                      </InsightIconCircle>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="num text-[18px] font-semibold tracking-tight text-ink">
                        {metric.rawDisplay}
                      </span>
                      <GoldRing
                        value={metric.score}
                        label={String(Math.round(metric.score))}
                        size={36}
                        stroke={3}
                        dimmed={!edgeScore.isReliable}
                      />
                    </div>

                    {/* Fixed-height hover detail reveal */}
                    <p className="disc-reveal-body num mt-2 truncate text-[10.5px] font-medium text-muted">
                      Weight {metric.weight}% · {metric.score}/100
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </InsightSectionCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 3. THREE HIGHLIGHT CARDS: Pass odds | Best day | Rules kept  */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.08, ease: IOS_EASE }}
        className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-3"
      >
        {/* 3A: Pass odds (gold ring) */}
        <div
          tabIndex={0}
          role="group"
          data-ov-reveal="hl:pass"
          data-open={touchOpenId === "hl:pass" ? "true" : undefined}
          onClick={() => handleTouchToggle("hl:pass")}
          className="disc-reveal flex h-full cursor-default flex-col justify-between rounded-[22px] border border-line bg-[var(--card-bg)] p-5 shadow-[var(--shadow-rest)] backdrop-blur-xl outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <InsightIconCircle tone="violet" size="sm">
                <Trophy className="h-3.5 w-3.5" />
              </InsightIconCircle>
              <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
                Pass odds
              </span>
            </div>
            <Link
              href="/lab"
              onClick={(e) => e.stopPropagation()}
              className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
            >
              Lab ›
            </Link>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              {passOdds.status === "ready" ? (
                <>
                  <p className="num text-[28px] font-semibold leading-none tracking-tight text-ink">
                    {passOdds.passRatePct}%
                  </p>
                  <p className="mt-1.5 truncate text-[12px] text-faint">
                    {passOdds.challengeName}
                  </p>
                </>
              ) : passOdds.status === "insufficient" ? (
                <>
                  <p className="text-[20px] font-semibold text-ink">Need 5+ trades</p>
                  <p className="mt-1 truncate text-[12px] text-faint">{passOdds.challengeName}</p>
                </>
              ) : (
                <>
                  <p className="text-[20px] font-semibold text-ink">No active eval</p>
                  <p className="mt-1 text-[12px] text-faint">Set up in Lab</p>
                </>
              )}
            </div>

            <GoldRing
              value={passOdds.status === "ready" ? passOdds.passRatePct : 0}
              label={passOdds.status === "ready" ? `${passOdds.passRatePct}%` : "—"}
              size={58}
              stroke={4.5}
              dimmed={passOdds.status !== "ready"}
            />
          </div>

          <p className="disc-reveal-body num mt-3 truncate text-[11.5px] font-medium text-muted">
            {passOdds.status === "ready"
              ? `Avg loss ${formatMoney(passOdds.meanLossUsd, currency, { compact: true })}${passOdds.medianDaysToPass != null ? ` · ~${passOdds.medianDaysToPass}d median` : ""}`
              : "500 Monte Carlo paths"}
          </p>
        </div>

        {/* 3B: Best day (tinted icon) */}
        <div
          tabIndex={0}
          role="group"
          data-ov-reveal="hl:bestday"
          data-open={touchOpenId === "hl:bestday" ? "true" : undefined}
          onClick={() => handleTouchToggle("hl:bestday")}
          className="disc-reveal flex h-full cursor-default flex-col justify-between rounded-[22px] border border-line bg-[var(--card-bg)] p-5 shadow-[var(--shadow-rest)] backdrop-blur-xl outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <InsightIconCircle tone="teal" size="sm">
                <CalendarDays className="h-3.5 w-3.5" />
              </InsightIconCircle>
              <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
                Best day
              </span>
            </div>
            <Link
              href="/journal"
              onClick={(e) => e.stopPropagation()}
              className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
            >
              Trades ›
            </Link>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="truncate font-display text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink">
                {bestDaySlice ? bestDaySlice.label : "—"}
              </p>
              <p
                className={cn(
                  "num mt-2 text-[15px] font-semibold leading-none",
                  bestDaySlice ? "text-profit" : "text-faint",
                )}
              >
                {bestDaySlice
                  ? fmtVal(unit === "r" ? bestDaySlice.totalR : bestDaySlice.netPnl, false)
                  : "No winning day"}
              </p>
            </div>

            <div className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-full border border-[var(--tone-teal-border)] bg-[var(--tone-teal-bg)] text-[var(--tone-teal)]">
              <CalendarDays className="h-6 w-6" />
            </div>
          </div>

          <p className="disc-reveal-body num mt-3 truncate text-[11.5px] font-medium text-muted">
            {bestDaySlice
              ? `${bestDaySlice.trades} ${bestDaySlice.trades === 1 ? "trade" : "trades"} · ${Math.round(bestDaySlice.winRate * 100)}% win`
              : "Log trades across weekdays"}
          </p>
        </div>

        {/* 3C: Rules kept (gold donut 34/69) */}
        <div
          tabIndex={0}
          role="group"
          data-ov-reveal="hl:rules"
          data-open={touchOpenId === "hl:rules" ? "true" : undefined}
          onClick={() => handleTouchToggle("hl:rules")}
          className="disc-reveal flex h-full cursor-default flex-col justify-between rounded-[22px] border border-line bg-[var(--card-bg)] p-5 shadow-[var(--shadow-rest)] backdrop-blur-xl outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <InsightIconCircle tone="gold" size="sm">
                <ShieldCheck className="h-3.5 w-3.5" />
              </InsightIconCircle>
              <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
                Rules kept
              </span>
            </div>
            <Link
              href="/progress?tab=discipline"
              onClick={(e) => e.stopPropagation()}
              className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
            >
              Discipline ›
            </Link>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="num text-[28px] font-semibold leading-none tracking-tight text-ink">
                {totalCheckedDays > 0 ? `${discipline.keptDays}/${totalCheckedDays}` : "—"}
              </p>
              <p className="num mt-1.5 text-[12px] text-faint">
                {totalCheckedDays > 0
                  ? `${Math.round(rulesKeptPct)}% kept days`
                  : dayLogs.length > 0
                    ? `${dayLogs.length} rest days`
                    : "No checks yet"}
              </p>
            </div>

            <GoldRing
              value={rulesKeptPct}
              label={totalCheckedDays > 0 ? `${discipline.keptDays}/${totalCheckedDays}` : "—"}
              size={58}
              stroke={5}
              dimmed={totalCheckedDays === 0}
              textClassName="text-[11px]"
            />
          </div>

          <p className="disc-reveal-body num mt-3 truncate text-[11.5px] font-medium text-muted">
            {totalCheckedDays > 0
              ? `Kept avg ${formatSignedMoney(discipline.keptAvgPnl, currency, { compact: true })}${discipline.brokenDays > 0 ? ` · Broken ${discipline.brokenDays}d` : ""}`
              : "Log setup & risk checks on trades"}
          </p>
        </div>
      </motion.div>

      {/* ============================================================ */}
      {/* 4. "WHEN YOU MAKE MONEY": Two Equal Cards                    */}
      {/*    (A) Profit-only Donut | (B) Half-hour Time Tiles          */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.12, ease: IOS_EASE }}
        className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2"
      >
        {/* 4A: Profit Donut by Session / Symbol / Side (losing slices listed separately!) */}
        <InsightSectionCard className="flex h-full flex-col">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <InsightIconCircle tone="gold" size="sm">
                <IconPie className="h-3.5 w-3.5" />
              </InsightIconCircle>
              <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                When you make money
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Profit breakdown dimension"
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-line bg-[var(--inset-bg)] p-0.5"
            >
              {MONEY_DONUT_TABS.map((opt) => {
                const active = moneyTab === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (!active) haptic.selection();
                      setMoneyTab(opt.id);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                      active ? "bg-gold-strong text-on-gold" : "text-muted hover:text-ink",
                    )}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-4">
            <ProfitOnlyDonut
              winningSlices={moneySlices.winning}
              formatVal={(v) => fmtVal(v)}
            />

            <div className="space-y-3">
              {/* Winning slices (drawn in donut) */}
              {moneySlices.winning.length > 0 && (
                <div className="space-y-1.5">
                  {moneySlices.winning.map((row, idx) => {
                    const rowId = `win-slice:${moneyTab}:${row.key}`;
                    const dotOpacity = DONUT_OPACITIES[idx % DONUT_OPACITIES.length]!;
                    return (
                      <div
                        key={row.key}
                        tabIndex={0}
                        role="group"
                        data-ov-reveal={rowId}
                        data-open={touchOpenId === rowId ? "true" : undefined}
                        onClick={() => handleTouchToggle(rowId)}
                        className="disc-reveal flex cursor-default items-center justify-between gap-2 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2 text-[13px] outline-none"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-gold-strong"
                            style={{ opacity: dotOpacity }}
                            aria-hidden="true"
                          />
                          <span className="truncate font-semibold text-ink">{row.label}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="disc-inline-reveal">
                            <span className="num pr-0.5 text-[11px] font-medium text-muted">
                              {row.trades}t · {Math.round(row.winRate * 100)}%
                            </span>
                          </span>
                          <span className="num font-semibold text-profit">
                            {fmtVal(row.value)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Losing slices — listed separately, NEVER drawn as donut parts */}
              {moneySlices.losing.length > 0 && (
                <div className="border-t border-line-soft/80 pt-2.5">
                  <span className="disc-caps mb-1.5 block text-[10px] font-medium text-faint">
                    Losing
                  </span>
                  <div className="space-y-1.5">
                    {moneySlices.losing.map((row) => {
                      const rowId = `loss-slice:${moneyTab}:${row.key}`;
                      return (
                        <div
                          key={row.key}
                          tabIndex={0}
                          role="group"
                          data-ov-reveal={rowId}
                          data-open={touchOpenId === rowId ? "true" : undefined}
                          onClick={() => handleTouchToggle(rowId)}
                          className="disc-reveal flex cursor-default items-center justify-between gap-2 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2 text-[13px] outline-none"
                        >
                          <span className="truncate font-medium text-muted">{row.label}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="disc-inline-reveal">
                              <span className="num pr-0.5 text-[11px] font-medium text-muted">
                                {row.trades}t · {Math.round(row.winRate * 100)}%
                              </span>
                            </span>
                            <span className="num font-semibold text-loss">
                              {fmtVal(row.value)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </InsightSectionCard>

        {/* 4B: Half-hour Time Tiles (stronger tint for bigger result) */}
        <InsightSectionCard className="flex h-full flex-col">
          <InsightSectionHeader
            icon={<IconClock className="h-3.5 w-3.5" />}
            iconTone="blue"
            title="By half hour · NY"
            right={
              halfHourMeta.best ? (
                <InsightChip tone="gold">
                  Best {halfHourMeta.best.slot}
                </InsightChip>
              ) : undefined
            }
          />

          {halfHourBuckets.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-[13px] text-faint">
              No entry times logged yet.
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-2 content-start gap-2.5 sm:grid-cols-3">
              {halfHourBuckets.map((b) => {
                const val = unit === "r" ? b.totalR : b.netPnl;
                const intensity = Math.min(1, Math.abs(val) / halfHourMeta.maxAbs);
                const bgAlpha = 0.05 + intensity * 0.16;
                const isBest = halfHourMeta.best?.slot === b.slot && val > 0;
                const tileId = `hh:${b.slot}`;
                const tintStyle =
                  val > 0
                    ? { backgroundColor: `color-mix(in srgb, var(--profit) ${Math.round(bgAlpha * 100)}%, var(--inset-bg))` }
                    : val < 0
                      ? { backgroundColor: `color-mix(in srgb, var(--loss) ${Math.round(bgAlpha * 100)}%, var(--inset-bg))` }
                      : undefined;

                return (
                  <div
                    key={b.slot}
                    tabIndex={0}
                    role="group"
                    aria-label={`${b.slot} NY: ${fmtVal(val)}, ${b.trades} trades, ${Math.round(b.winRate * 100)}% win`}
                    data-ov-reveal={tileId}
                    data-open={touchOpenId === tileId ? "true" : undefined}
                    onClick={() => handleTouchToggle(tileId)}
                    style={tintStyle}
                    className={cn(
                      "disc-reveal flex cursor-default flex-col justify-between rounded-[16px] border p-3 outline-none",
                      isBest ? "border-gold/65" : "border-[var(--inset-border)]",
                      !tintStyle && "bg-[var(--inset-bg)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="num text-[11.5px] font-semibold text-muted">
                        {b.slot}
                      </span>
                      {isBest && (
                        <span className="h-1.5 w-1.5 rounded-full bg-gold-strong" aria-hidden="true" />
                      )}
                    </div>

                    <p className={cn("num mt-2 text-[16px] font-semibold leading-none tracking-tight", moneyTone(val))}>
                      {fmtVal(val)}
                    </p>

                    <p className="disc-reveal-body num mt-2 truncate text-[10.5px] font-medium text-muted">
                      {b.trades}t · {Math.round(b.winRate * 100)}% win
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </InsightSectionCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 5. HOLD TIME: 5 Tiles (<5m to 1h+) + "See all trades" scatter */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.16, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<IconHourglass className="h-3.5 w-3.5" />}
            iconTone="violet"
            title="Hold time"
            right={
              holdSummary.count > 0 ? (
                <button
                  type="button"
                  aria-expanded={showScatter}
                  onClick={() => {
                    haptic.selection();
                    setShowScatter((v) => !v);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors",
                    showScatter
                      ? "border-gold bg-gold/15 text-gold"
                      : "border-line bg-[var(--inset-bg)] text-muted hover:border-gold/50 hover:text-ink",
                  )}
                >
                  <span>{showScatter ? "Hide trades" : "See all trades"}</span>
                  <IconChevronDown
                    className={cn("h-3 w-3 transition-transform duration-200", showScatter && "rotate-180")}
                  />
                </button>
              ) : undefined
            }
          />

          <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {holdSummary.buckets.map((b) => {
              const val = unit === "r" ? b.totalR : b.netPnl;
              const isBest = holdSummary.bestId === b.id;
              const winPct = Math.round(b.winRate * 100);
              const tileId = `hold:${b.id}`;

              return (
                <div
                  key={b.id}
                  tabIndex={0}
                  role="group"
                  aria-label={`Hold ${b.label}: ${b.trades > 0 ? `${fmtVal(val)}, ${winPct}% win` : "no trades"}`}
                  data-ov-reveal={tileId}
                  data-open={touchOpenId === tileId ? "true" : undefined}
                  onClick={() => handleTouchToggle(tileId)}
                  className={cn(
                    "disc-reveal flex h-full cursor-default flex-col justify-between rounded-[18px] border bg-[var(--inset-bg)] p-3.5 outline-none",
                    isBest ? "border-gold" : "border-[var(--inset-border)]",
                    b.trades === 0 && "opacity-55",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="disc-caps text-[11px] font-semibold text-faint">
                      {b.label}
                    </span>
                    <GoldRing
                      value={b.trades > 0 ? winPct : 0}
                      label={b.trades > 0 ? `${winPct}%` : "—"}
                      size={38}
                      stroke={3}
                      dimmed={b.trades === 0}
                      textClassName="text-[10px]"
                    />
                  </div>

                  <p
                    className={cn(
                      "num mt-3 text-[19px] font-semibold leading-none tracking-tight",
                      b.trades > 0 ? moneyTone(val) : "text-faint",
                    )}
                  >
                    {b.trades > 0 ? fmtVal(val) : "—"}
                  </p>

                  <p className="disc-reveal-body num mt-2 truncate text-[11px] font-medium text-muted">
                    {b.trades > 0
                      ? `${b.trades}t${b.avgHold != null ? ` · avg ${formatHoldLabel(b.avgHold)}` : ""}`
                      : "No trades"}
                  </p>
                </div>
              );
            })}
          </div>

          <AnimatePresence initial={false}>
            {showScatter && (
              <motion.div
                initial={reduce ? { opacity: 1 } : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: IOS_EASE }}
                className="overflow-hidden"
              >
                <HoldScatterPlot
                  points={holdScatter.points}
                  unit={unit}
                  currency={currency}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </InsightSectionCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 6. BREAKDOWN: Tiles (name, win ring, net, avg) + Icon Chips  */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.2, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <InsightIconCircle tone="teal" size="sm">
                <IconGrid className="h-3.5 w-3.5" />
              </InsightIconCircle>
              <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                Breakdown
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Breakdown dimension"
              className="flex flex-wrap items-center gap-1.5"
            >
              {PRIMARY_BREAKDOWN_SLICES.map((opt) => {
                const active = breakdownSlice === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (!active) haptic.selection();
                      setBreakdownSlice(opt.id);
                      setMoreOpen(false);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors",
                      active
                        ? "border-gold-strong bg-gold-strong text-on-gold"
                        : "border-line bg-[var(--inset-bg)] text-muted hover:border-gold/45 hover:text-ink",
                    )}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}

              {/* Extras under "More" */}
              <div className="relative" data-ov-more="true">
                <button
                  type="button"
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  onClick={() => setMoreOpen((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors",
                    activeMoreOption
                      ? "border-gold-strong bg-gold-strong text-on-gold"
                      : "border-line bg-[var(--inset-bg)] text-muted hover:border-gold/45 hover:text-ink",
                  )}
                >
                  {activeMoreOption ? activeMoreOption.icon : null}
                  <span>{activeMoreOption ? activeMoreOption.label : "More"}</span>
                  <IconChevronDown
                    className={cn("h-3 w-3 transition-transform duration-150", moreOpen && "rotate-180")}
                  />
                </button>

                {moreOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-30 mt-1.5 min-w-[164px] rounded-[16px] border border-line bg-overlay p-1.5 shadow-lift backdrop-blur-xl"
                  >
                    {MORE_BREAKDOWN_SLICES.map((opt) => {
                      const active = breakdownSlice === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            haptic.selection();
                            setBreakdownSlice(opt.id);
                            setMoreOpen(false);
                          }}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[12px] font-medium transition-colors",
                            active
                              ? "bg-gold/15 font-semibold text-gold"
                              : "text-muted hover:bg-well hover:text-ink",
                          )}
                        >
                          {opt.icon}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {breakdownRows.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-faint">
              No trades available for this breakdown.
            </div>
          ) : (
            <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {breakdownRows.map((row) => {
                const net = unit === "r" ? row.totalR : row.netPnl;
                const avg = unit === "r" ? row.avgR : row.avgPnl;
                const winPct = Math.round(row.winRate * 100);
                const isBest = bestBreakdownKey === row.key;
                const tileId = `bk:${breakdownSlice}:${row.key}`;

                return (
                  <div
                    key={row.key}
                    tabIndex={0}
                    role="group"
                    aria-label={`${row.label}: ${fmtVal(net)}, ${winPct}% win`}
                    data-ov-reveal={tileId}
                    data-open={touchOpenId === tileId ? "true" : undefined}
                    onClick={() => handleTouchToggle(tileId)}
                    className={cn(
                      "disc-reveal flex h-full cursor-default flex-col justify-between rounded-[18px] border bg-[var(--inset-bg)] p-3.5 outline-none",
                      isBest ? "border-gold" : "border-[var(--inset-border)]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate pt-0.5 text-[13.5px] font-semibold text-ink">
                        {row.label}
                      </span>
                      <GoldRing
                        value={winPct}
                        label={`${winPct}%`}
                        size={36}
                        stroke={3}
                        textClassName="text-[9.5px]"
                      />
                    </div>

                    <div className="mt-3">
                      <p className={cn("num text-[18px] font-semibold leading-none tracking-tight", moneyTone(net))}>
                        {fmtVal(net)}
                      </p>
                      <p className="num mt-1.5 text-[11.5px] text-muted">
                        Avg{" "}
                        <span className={cn("font-semibold", avg != null ? moneyTone(avg) : "text-faint")}>
                          {avg != null ? fmtVal(avg) : "—"}
                        </span>
                      </p>
                    </div>

                    <p className="disc-reveal-body num mt-2 truncate text-[10.5px] font-medium text-muted">
                      {row.trades} {row.trades === 1 ? "trade" : "trades"} · {winPct}% win
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </InsightSectionCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 7. DAILY P&L: Full-Year Calendar Boxes (Same as Discipline)  */}
      {/* ============================================================ */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.24, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<CalendarDays className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Daily P&L"
            right={
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <span className="num">
                  {calYearStats.sessions} {calYearStats.sessions === 1 ? "session" : "sessions"} ·{" "}
                  <span className={cn("font-semibold", moneyTone(calYearStats.net))}>
                    {formatSignedMoney(calYearStats.net, currency, { compact: Math.abs(calYearStats.net) >= 10000 })}
                  </span>
                </span>
                <div
                  className="inline-flex items-center gap-0.5 rounded-full border border-line bg-[var(--inset-bg)] px-1 py-0.5"
                  role="group"
                  aria-label="Select Daily P&L year"
                >
                  <button
                    type="button"
                    disabled={calYear <= calMinYear}
                    onClick={() => setCalYear((y) => y - 1)}
                    aria-label="Previous year"
                    className="grid h-5 w-5 place-items-center rounded-full text-muted transition-colors hover:text-ink disabled:opacity-35"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                  </button>
                  <span className="min-w-[38px] text-center text-[11.5px] font-semibold text-ink tabular-nums">
                    {calYear}
                  </span>
                  <button
                    type="button"
                    disabled={calYear >= calMaxYear}
                    onClick={() => setCalYear((y) => y + 1)}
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

          {/* Desktop: Full Year 1 Jan – 31 Dec */}
          <div className="hidden sm:block">
            <PnlCalendarBand
              grid={calFullGrid}
              selectedDate={selectedCalDate}
              onHover={setHoveredCalDay}
              onSelect={(day) =>
                setSelectedCalDate((cur) => (cur === day.date ? null : day.date))
              }
              gapClass="gap-[3px] lg:gap-[4px]"
              cellRadiusClass="rounded-[3px]"
            />
          </div>

          {/* Phone portrait: Two stacked halves (Jan–Jun & Jul–Dec), zero sideways scroll */}
          <div className="space-y-3.5 sm:hidden">
            <PnlCalendarBand
              grid={calFirstHalf}
              selectedDate={selectedCalDate}
              onHover={setHoveredCalDay}
              onSelect={(day) =>
                setSelectedCalDate((cur) => (cur === day.date ? null : day.date))
              }
              gapClass="gap-[2px]"
              cellRadiusClass="rounded-[2px]"
            />
            <PnlCalendarBand
              grid={calSecondHalf}
              selectedDate={selectedCalDate}
              onHover={setHoveredCalDay}
              onSelect={(day) =>
                setSelectedCalDate((cur) => (cur === day.date ? null : day.date))
              }
              gapClass="gap-[2px]"
              cellRadiusClass="rounded-[2px]"
            />
          </div>

          {/* Fixed single status line below calendar (zero floating popups) */}
          <div className="mt-3 flex min-h-[24px] flex-wrap items-center justify-between gap-2 border-t border-line-soft/70 pt-2.5">
            <div className="num flex min-w-0 items-center gap-2 text-[11.5px]">
              {activeCalDay ? (
                <>
                  <span className="font-semibold text-ink">
                    {formatDayLabel(activeCalDay.date)}
                  </span>
                  <span className="text-faint">·</span>
                  <span className="text-muted">
                    {activeCalDay.trades > 0
                      ? `${activeCalDay.trades} ${activeCalDay.trades === 1 ? "trade" : "trades"}`
                      : "No trades"}
                  </span>
                  {activeCalDay.pnl !== null && (
                    <>
                      <span className="text-faint">·</span>
                      <span className={cn("font-semibold", moneyTone(activeCalDay.pnl))}>
                        {activeCalDay.pnl === 0
                          ? formatMoney(0, currency)
                          : formatSignedMoney(activeCalDay.pnl, currency)}
                      </span>
                    </>
                  )}
                  {activeCalDay.trades > 0 && (
                    <>
                      <span className="text-faint">·</span>
                      <Link
                        href={`/journal?date=${activeCalDay.date}`}
                        className="font-medium text-gold hover:opacity-80"
                      >
                        Journal ›
                      </Link>
                    </>
                  )}
                </>
              ) : (
                <span className="text-faint">
                  Hover a day for P&amp;L · Click to pin
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-faint">
              <span>Loss</span>
              <span className="h-2.5 w-2.5 rounded-[2.5px] border border-loss bg-loss" />
              <span className="h-2.5 w-2.5 rounded-[2.5px] border border-loss/45 bg-loss/45" />
              <span className="h-2.5 w-2.5 rounded-[2.5px] border border-line-soft bg-transparent" />
              <span className="h-2.5 w-2.5 rounded-[2.5px] border border-profit/45 bg-profit/45" />
              <span className="h-2.5 w-2.5 rounded-[2.5px] border border-profit bg-profit" />
              <span>Win</span>
            </div>
          </div>
        </InsightSectionCard>
      </motion.div>

      {/* ============================================================ */}
      {/* 8. BACKTEST REPLAYS: 3 Cards with Firm Logo, Chip, and P&L   */}
      {/* ============================================================ */}
      {topReplays.length > 0 && (
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.28, ease: IOS_EASE }}
        >
          <InsightSectionCard>
            <InsightSectionHeader
              icon={<IconPlay className="h-3.5 w-3.5" />}
              iconTone="blue"
              title="Backtest replays"
              right={
                <Link
                  href="/backtesting"
                  className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
                >
                  All replays ›
                </Link>
              }
            />

            <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-3">
              {topReplays.map((sess) => {
                const st = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
                const outcome = sess.challengeOutcome;
                const statusChipLabel =
                  outcome === "passed"
                    ? "Passed"
                    : outcome === "failed"
                      ? "Failed"
                      : sess.status === "completed"
                        ? "Completed"
                        : "Active";
                const statusTone: InsightTone =
                  outcome === "passed"
                    ? "gold"
                    : outcome === "failed"
                      ? "violet"
                      : "blue";

                return (
                  <Link
                    key={sess.id}
                    href={`/backtesting/session?id=${sess.id}`}
                    className="disc-reveal flex h-full flex-col justify-between rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-4 outline-none"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FirmBadge
                          source={{
                            firmId: sess.firmId ?? undefined,
                            firmName: sess.firmName ?? undefined,
                            name: sess.sessionName,
                          }}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-ink">
                            {sess.sessionName}
                          </p>
                          <p className="truncate text-[11px] text-faint">
                            {sess.firmName || st?.name || sess.instruments.join(" + ")}
                          </p>
                        </div>
                      </div>

                      <InsightChip tone={statusTone}>{statusChipLabel}</InsightChip>
                    </div>

                    <p className={cn("num mt-4 text-[22px] font-semibold leading-none tracking-tight", moneyTone(sess.netPnl))}>
                      {sess.netPnl === 0
                        ? formatMoney(0, currency)
                        : formatSignedMoney(sess.netPnl, currency, { compact: Math.abs(sess.netPnl) >= 10000 })}
                    </p>

                    <p className="disc-reveal-body num mt-2.5 truncate text-[11px] font-medium text-muted">
                      {sess.instruments.join(" + ")} · {fmtDay(sess.dateRange.start)} · {sess.totalTrades}t · {Math.round(sess.winRate)}%
                    </p>
                  </Link>
                );
              })}
            </div>
          </InsightSectionCard>
        </motion.div>
      )}
    </div>
  );
}

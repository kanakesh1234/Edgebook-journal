"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { useApp } from "@/lib/store";
import { resolveReplayStrategy } from "@/lib/strategies";
import { ReplaySessionPills } from "@/components/backtesting/replay-session-pills";
import { fmtDay } from "@/components/lab/lab-model";
import {
  computeDisciplineStats,
  computeSlices,
  computeStrategySummaries,
  sortEntriesChronologically,
  type SliceKind,
  type StatUnit,
} from "@/lib/stats";
import {
  computeEdgeScore,
  type EdgeScoreMetric,
  type EdgeScoreMetricKey,
  type EdgeScoreResult,
} from "@/lib/edge-score";
import { formatDateMedium, formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { EquityCurve, type CurvePoint } from "@/components/charts/equity-curve";
import { Sparkline } from "@/components/charts/sparkline";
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
const MAX_CHECKLIST_PREVIEW = 3;
const MAX_RECENT_PREVIEW = 5;
const MAX_SLICE_PREVIEW = 3;

const PICKER_TONES: InsightTone[] = ["gold", "violet", "blue", "teal"];
const DONUT_OPACITIES = [1, 0.72, 0.48, 0.3, 0.18];

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

function formatShortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m < 0 || m > 11 || !Number.isFinite(d)) return iso;
  return `${months[m]} ${d}`;
}

function moneyTone(v: number): string {
  if (v > 0) return "text-profit";
  if (v < 0) return "text-loss";
  return "text-muted";
}

/* ------------------------------------------------------------------ */
/*  Compact Vector Icons (non-money tones: gold / violet / blue / teal) */
/* ------------------------------------------------------------------ */

const IconClock = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15.5 14" />
  </IconWrap>
);

const IconLayers = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 12 12 17 22 12" />
    <polyline points="2 17 12 22 22 17" />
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

const IconArrowUpRight = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M7 17 17 7" />
    <path d="M8 7h9v9" />
  </IconWrap>
);

const IconArrowDownRight = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M7 7 17 17" />
    <path d="M17 8v9H8" />
  </IconWrap>
);

const IconPie = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M21.2 15.9A10 10 0 1 1 8 2.8" />
    <path d="M22 12A10 10 0 0 0 12 2v10z" />
  </IconWrap>
);

const STRATEGY_SLICES: { id: SliceKind; label: string; icon: ReactNode }[] = [
  { id: "day", label: "Day", icon: <CalendarDays className="h-3.5 w-3.5" /> },
  { id: "time", label: "Time", icon: <IconClock className="h-3.5 w-3.5" /> },
  { id: "session", label: "Session", icon: <IconSunrise className="h-3.5 w-3.5" /> },
  { id: "hold", label: "Hold", icon: <IconHourglass className="h-3.5 w-3.5" /> },
  { id: "side", label: "Side", icon: <IconArrows className="h-3.5 w-3.5" /> },
  { id: "symbol", label: "Instrument", icon: <IconBars className="h-3.5 w-3.5" /> },
];

function pickerIcon(idx: number): { icon: ReactNode; tone: InsightTone } {
  const tone = PICKER_TONES[idx % PICKER_TONES.length]!;
  switch (idx % 4) {
    case 0:
      return { icon: <Trophy className="h-3.5 w-3.5" />, tone };
    case 1:
      return { icon: <Target className="h-3.5 w-3.5" />, tone };
    case 2:
      return { icon: <Zap className="h-3.5 w-3.5" />, tone };
    default:
      return { icon: <Sparkles className="h-3.5 w-3.5" />, tone };
  }
}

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
/*  Gold Score Ring (used in Picker tiles, Radar center, Factor tiles) */
/* ------------------------------------------------------------------ */

function ScoreRing({
  score,
  size = 38,
  stroke = 3,
  dimmed = false,
  className,
}: {
  score: number;
  size?: number;
  stroke?: number;
  dimmed?: boolean;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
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
          transition={{ duration: reduce ? 0 : 0.6, ease: IOS_EASE }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span
        className={cn(
          "num absolute font-semibold leading-none",
          size >= 60 ? "text-[22px]" : "text-[11px]",
          dimmed ? "text-muted" : "text-ink",
        )}
      >
        {clamped}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Large Gold Radar with Overall Score in a Gold Ring                 */
/* ------------------------------------------------------------------ */

function EdgeRadar({
  result,
  hoveredKey,
}: {
  result: EdgeScoreResult;
  hoveredKey: EdgeScoreMetricKey | null;
}) {
  const reduce = useReducedMotion();
  const metrics = result.metrics;
  const count = metrics.length || 6;
  const cx = 140;
  const cy = 128;
  const maxR = 92;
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
        viewBox="0 0 280 256"
        className="h-[238px] w-full max-w-[290px] overflow-visible"
        role="img"
        aria-label={`Edge Score ${result.score} out of 100`}
      >
        {/* Concentric hexagonal grid */}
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

        {/* Radial axes */}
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
              strokeOpacity={isHot ? 0.85 : 0.5}
              strokeWidth={isHot ? 1.5 : 1}
            />
          );
        })}

        {/* Gold radar polygon */}
        <motion.polygon
          points={dataPoints}
          fill="var(--gold-strong)"
          fillOpacity={result.isReliable ? 0.18 : 0.1}
          stroke="var(--gold-strong)"
          strokeWidth={2}
          strokeLinejoin="round"
          initial={reduce ? false : { opacity: 0, scale: 0.88 }}
          animate={{ opacity: 1, scale: 1 }}
          style={{ transformOrigin: `${cx}px ${cy}px` }}
          transition={{ duration: reduce ? 0 : 0.45, ease: IOS_EASE }}
        />

        {/* Vertex dots */}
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

        {/* Axis short labels */}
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

        {/* Center backdrop for the gold score ring */}
        <circle
          cx={cx}
          cy={cy}
          r={35}
          fill="var(--surface)"
          stroke="var(--line-soft)"
          strokeWidth={1}
        />
      </svg>

      {/* Gold score ring centered over the radar */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <ScoreRing
          score={result.score}
          size={64}
          stroke={4.5}
          dimmed={!result.isReliable}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Where It Works — Gold Donut with Best Slice Named in the Centre    */
/* ------------------------------------------------------------------ */

interface DonutSliceItem {
  key: string;
  label: string;
  value: number;
  trades: number;
  winRate: number;
}

function WhereItWorksDonut({
  slices,
  formatVal,
}: {
  slices: DonutSliceItem[];
  formatVal: (v: number) => string;
}) {
  const reduce = useReducedMotion();
  const size = 168;
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  const positive = slices.filter((s) => s.value > 0);
  const basis = positive.length > 0 ? positive : slices.filter((s) => Math.abs(s.value) > 0);
  const total = basis.reduce((sum, s) => sum + Math.abs(s.value), 0);
  const best = slices[0] ?? null;

  let offset = 0;
  const segments = basis.slice(0, 5).map((s, idx) => {
    const share = total > 0 ? Math.abs(s.value) / total : 0;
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
            transition={{ duration: reduce ? 0 : 0.38, delay: reduce ? 0 : 0.05 * idx, ease: IOS_EASE }}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ))}
      </svg>

      {best && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          <span className="max-w-[104px] truncate text-[13px] font-semibold leading-tight text-ink">
            {best.label}
          </span>
          <span className={cn("num mt-0.5 text-[12px] font-semibold", moneyTone(best.value))}>
            {formatVal(best.value)}
          </span>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main View: Analytics > Strategies                                  */
/* ------------------------------------------------------------------ */

export function StrategiesView({
  entries,
  sessions = [],
  unit,
  currency,
}: {
  entries: JournalEntry[];
  sessions?: BacktestSessionSummary[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const playbook = useApp((s) => s.settings.playbook ?? []);
  const startingEquity = useApp((s) => s.settings.startingEquity);
  const reduce = useReducedMotion();

  const [selectedSetup, setSelectedSetup] = useState<string | null>(null);
  const [sliceKind, setSliceKind] = useState<SliceKind>("day");
  const [sortBy, setSortBy] = useState<"net" | "edge">("net");
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [hoveredFactor, setHoveredFactor] = useState<EdgeScoreMetricKey | null>(null);
  const [showAllSlices, setShowAllSlices] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [showAllTrades, setShowAllTrades] = useState(false);
  const [touchOpenId, setTouchOpenId] = useState<string | null>(null);

  // Close touch-opened hover details on outside tap or Escape
  useEffect(() => {
    if (!touchOpenId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-strat-reveal]")?.getAttribute("data-strat-reveal") === touchOpenId) {
        return;
      }
      setTouchOpenId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTouchOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [touchOpenId]);

  const handleTouchToggle = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
      setTouchOpenId((cur) => (cur === id ? null : id));
    }
  };

  const rawStrategies = useMemo(() => computeStrategySummaries(entries), [entries]);

  const strategyEdgeScores = useMemo(() => {
    const grouped = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      const setup = e.setup.trim() || "Untagged setup";
      const list = grouped.get(setup);
      if (list) list.push(e);
      else grouped.set(setup, [e]);
    }
    const out = new Map<string, EdgeScoreResult>();
    for (const [setup, list] of grouped.entries()) {
      out.set(setup, computeEdgeScore(list, { startingBalance: startingEquity }));
    }
    return out;
  }, [entries, startingEquity]);

  const strategies = useMemo(() => {
    if (sortBy === "net") return rawStrategies;
    return [...rawStrategies].sort((a, b) => {
      const ea = strategyEdgeScores.get(a.setup);
      const eb = strategyEdgeScores.get(b.setup);
      const relA = ea?.isReliable ? 1 : 0;
      const relB = eb?.isReliable ? 1 : 0;
      if (relA !== relB) return relB - relA;
      const sa = ea?.score ?? 0;
      const sb = eb?.score ?? 0;
      if (sa !== sb) return sb - sa;
      return b.trades - a.trades;
    });
  }, [rawStrategies, sortBy, strategyEdgeScores]);

  const activeSetup = useMemo(() => {
    if (selectedSetup && strategies.some((s) => s.setup === selectedSetup)) {
      return selectedSetup;
    }
    return strategies[0]?.setup ?? null;
  }, [strategies, selectedSetup]);

  const activeEdgeScore = useMemo(
    () => (activeSetup ? strategyEdgeScores.get(activeSetup) ?? computeEdgeScore([]) : computeEdgeScore([])),
    [activeSetup, strategyEdgeScores],
  );

  const activeRow = useMemo(
    () => strategies.find((s) => s.setup === activeSetup) ?? null,
    [strategies, activeSetup],
  );

  // Per-strategy cumulative R (or P&L fallback) sparklines for picker tiles
  const strategySparklines = useMemo(() => {
    const sorted = sortEntriesChronologically(entries);
    const map = new Map<string, number[]>();
    for (const e of sorted) {
      const setup = e.setup.trim() || "Untagged setup";
      const delta = e.rr != null && Number.isFinite(e.rr) ? e.rr : e.pnl;
      const arr = map.get(setup) ?? [0];
      arr.push(arr[arr.length - 1]! + delta);
      map.set(setup, arr);
    }
    return map;
  }, [entries]);

  const strategyEntries = useMemo(() => {
    if (!activeSetup) return [];
    const sorted = sortEntriesChronologically(entries);
    return sorted.filter((e) => (e.setup.trim() || "Untagged setup") === activeSetup);
  }, [entries, activeSetup]);

  const rCurvePoints = useMemo<CurvePoint[]>(() => {
    const validR = strategyEntries.filter((e) => e.rr != null && Number.isFinite(e.rr));
    if (validR.length === 0) return [];
    let running = 0;
    const pts: CurvePoint[] = [{ date: validR[0]!.date, equity: 0, pnl: 0, kind: "start" }];
    for (const e of validR) {
      const r = e.rr!;
      running += r;
      pts.push({ date: e.date, equity: running, pnl: r, kind: "day" });
    }
    return pts;
  }, [strategyEntries]);

  const sliceRows = useMemo(() => {
    const raw = computeSlices(strategyEntries, sliceKind);
    return [...raw].sort((a, b) => {
      const va = unit === "r" ? a.totalR : a.netPnl;
      const vb = unit === "r" ? b.totalR : b.netPnl;
      return vb - va;
    });
  }, [strategyEntries, sliceKind, unit]);

  const discipline = useMemo(() => computeDisciplineStats(strategyEntries), [strategyEntries]);

  const recentTradesAll = useMemo(() => [...strategyEntries].reverse(), [strategyEntries]);
  const visibleTrades = showAllTrades
    ? recentTradesAll
    : recentTradesAll.slice(0, MAX_RECENT_PREVIEW);
  const visibleChecklist = showAllChecklist
    ? discipline.checklistImpact
    : discipline.checklistImpact.slice(0, MAX_CHECKLIST_PREVIEW);
  const visibleSlices = showAllSlices
    ? sliceRows
    : sliceRows.slice(0, MAX_SLICE_PREVIEW);

  const fmtVal = (v: number, compact = true) => {
    if (unit === "r") return fmtR(v);
    if (v === 0) return formatMoney(0, currency);
    return formatSignedMoney(v, currency, compact ? { compact: Math.abs(v) >= 1000 } : undefined);
  };

  const replayCards = sessions.length > 0 ? (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: 0.16, ease: IOS_EASE }}
    >
      <InsightSectionCard>
        <InsightSectionHeader
          icon={<IconTrend className="h-3.5 w-3.5" />}
          iconTone="blue"
          title="Replay sessions"
          right={
            <Link
              href="/backtesting"
              className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
            >
              All replays ›
            </Link>
          }
        />

        <div className="space-y-2">
          {sessions.map((sess) => {
            const st = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
            return (
              <Link
                key={sess.id}
                href={`/backtesting/session?id=${sess.id}`}
                className="disc-reveal flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 text-[13px] outline-none"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-ink">{sess.sessionName}</span>
                    <ReplaySessionPills session={sess} />
                    {st && (
                      <InsightChip tone="neutral" className="font-medium">
                        {st.name}
                      </InsightChip>
                    )}
                  </div>
                  <p className="num mt-0.5 text-[11.5px] text-faint">
                    {sess.instruments.join(" + ")} · {fmtDay(sess.dateRange.start)} · {sess.totalTrades}t · {Math.round(sess.winRate)}%
                  </p>
                </div>
                <span className={cn("num shrink-0 font-semibold", moneyTone(sess.netPnl))}>
                  {sess.netPnl === 0
                    ? formatMoney(0, currency)
                    : formatSignedMoney(sess.netPnl, currency, { compact: true })}
                </span>
              </Link>
            );
          })}
        </div>
      </InsightSectionCard>
    </motion.div>
  ) : null;

  if (strategies.length === 0 || !activeRow) {
    if (replayCards) {
      return <div className="space-y-5">{replayCards}</div>;
    }
    return (
      <InsightSectionCard className="px-6 py-12 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="mt-4 font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
          No strategies logged yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] text-muted">
          Tag trades with a setup to compare expectancy, R curves, and where each strategy works.
        </p>
      </InsightSectionCard>
    );
  }

  const rCurveEnd = rCurvePoints.length > 0 ? rCurvePoints[rCurvePoints.length - 1]!.equity : 0;
  const validRCount = Math.max(0, rCurvePoints.length - 1);
  const scrubbedPoint =
    scrubIdx != null && scrubIdx >= 0 && scrubIdx < rCurvePoints.length
      ? rCurvePoints[scrubIdx]!
      : null;

  const activeNet = unit === "r" ? activeRow.totalR : activeRow.netPnl;

  return (
    <div className="space-y-5">
      {/* 1. STRATEGY PICKER — 4 tiles in one row, equal height */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<Trophy className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Strategies"
            right={
              <div
                role="group"
                aria-label="Sort strategies"
                className="inline-flex items-center rounded-full border border-line bg-[var(--inset-bg)] p-0.5 text-[11px]"
              >
                {(
                  [
                    { id: "net", label: "Net" },
                    { id: "edge", label: "Edge" },
                  ] as const
                ).map((opt) => {
                  const active = sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (!active) haptic.selection();
                        setSortBy(opt.id);
                      }}
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-semibold transition-colors",
                        active ? "bg-gold-strong text-on-gold" : "text-muted hover:text-ink",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            }
          />

          <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {strategies.map((row, idx) => {
              const selected = row.setup === activeRow.setup;
              const net = unit === "r" ? row.totalR : row.netPnl;
              const edge = strategyEdgeScores.get(row.setup) ?? computeEdgeScore([]);
              const spark = strategySparklines.get(row.setup) ?? [];
              const { icon, tone } = pickerIcon(idx);

              return (
                <button
                  key={row.setup}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    if (!selected) haptic.selection();
                    setSelectedSetup(row.setup);
                    setScrubIdx(null);
                    setShowAllSlices(false);
                    setShowAllChecklist(false);
                    setShowAllTrades(false);
                  }}
                  className={cn(
                    "disc-reveal flex h-full w-full flex-col justify-between rounded-[18px] border bg-[var(--inset-bg)] p-3.5 text-left outline-none",
                    selected ? "border-gold" : "border-[var(--inset-border)]",
                  )}
                >
                  {/* Top row: tinted icon + name + gold edge-score ring */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <InsightIconCircle tone={tone} size="sm">
                        {icon}
                      </InsightIconCircle>
                      <span className="truncate text-[13.5px] font-semibold text-ink">
                        {row.setup}
                      </span>
                    </div>
                    <ScoreRing score={edge.score} size={34} stroke={2.8} dimmed={!edge.isReliable} />
                  </div>

                  {/* Net value (green/red for money) */}
                  <p className={cn("num mt-2.5 text-[20px] font-semibold leading-none tracking-tight", moneyTone(net))}>
                    {fmtVal(net)}
                  </p>

                  {/* Fixed-height hover detail reveal inside tile */}
                  <p className="disc-reveal-body num mt-1.5 truncate text-[11px] font-medium text-muted">
                    {row.trades}t · {Math.round(row.winRate * 100)}% win
                    {row.avgR != null ? ` · ${fmtR(row.avgR)}/t` : ""}
                  </p>

                  {/* Tiny gold sparkline */}
                  <div className="mt-2 flex items-center">
                    <Sparkline values={spark} tone="gold" className="h-7 w-[116px]" />
                  </div>
                </button>
              );
            })}
          </div>
        </InsightSectionCard>
      </motion.div>

      {/* 2. HERO — Gold card with Name, Net, 4 Stat Boxes beside Compact Gold Equity Curve */}
      <motion.div
        key={`hero:${activeRow.setup}`}
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.04, ease: IOS_EASE }}
      >
        <InsightHeroCard>
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
            {/* Left: Name, Net, 4 Stat Boxes */}
            <div className="flex flex-col justify-between gap-4 lg:col-span-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="truncate font-display text-[24px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
                    {activeRow.setup}
                  </h2>
                  <InsightChip tone="gold">
                    Edge {Math.round(activeEdgeScore.score)}
                  </InsightChip>
                </div>

                <p
                  className={cn(
                    "num mt-2 text-[32px] font-semibold leading-none tracking-[-0.02em]",
                    moneyTone(activeNet),
                  )}
                >
                  {unit === "r"
                    ? fmtR(activeRow.totalR)
                    : activeRow.netPnl === 0
                      ? formatMoney(0, currency)
                      : formatSignedMoney(activeRow.netPnl, currency)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <InsightHeroStatBox
                  label="Profit factor"
                  value={
                    activeRow.profitFactor == null
                      ? "—"
                      : Number.isFinite(activeRow.profitFactor)
                        ? activeRow.profitFactor.toFixed(2)
                        : "∞"
                  }
                  icon={<Zap className="h-3.5 w-3.5" />}
                  iconTone="gold"
                />
                <InsightHeroStatBox
                  label="Win rate"
                  value={`${Math.round(activeRow.winRate * 100)}%`}
                  icon={<Target className="h-3.5 w-3.5" />}
                  iconTone="teal"
                />
                <InsightHeroStatBox
                  label="Avg hold"
                  value={activeRow.avgHoldMin != null ? `${Math.round(activeRow.avgHoldMin)}m` : "—"}
                  icon={<IconClock className="h-3.5 w-3.5" />}
                  iconTone="blue"
                />
                <InsightHeroStatBox
                  label="Trades"
                  value={String(activeRow.trades)}
                  icon={<IconLayers className="h-3.5 w-3.5" />}
                  iconTone="violet"
                />
              </div>
            </div>

            {/* Right: Compact Gold Equity Curve (no floating popup; scrub shows inline above) */}
            <div className="flex flex-col justify-between rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-3.5 lg:col-span-6">
              <div className="flex items-center justify-between gap-2 px-1 text-[12px]">
                <span className="font-semibold text-ink">
                  {scrubbedPoint
                    ? scrubbedPoint.kind === "start"
                      ? "Start"
                      : formatDateMedium(scrubbedPoint.date)
                    : "Equity curve"}
                </span>
                <span className="num font-semibold text-gold">
                  {scrubbedPoint
                    ? fmtR(scrubbedPoint.equity)
                    : validRCount > 0
                      ? fmtR(rCurveEnd)
                      : "—"}
                </span>
              </div>

              <EquityCurve
                points={rCurvePoints}
                currency={currency}
                unit="r"
                tone="gold"
                baselineLabel="0.0R"
                emptyLabel="Add R-multiples to plot this strategy's curve."
                rangeKey={`strat:${activeRow.setup}:${validRCount}`}
                onScrub={setScrubIdx}
                hideScrubChip
                className="h-[188px] sm:h-[208px]"
              />
            </div>
          </div>
        </InsightHeroCard>
      </motion.div>

      {/* 3. EDGE SCORE — Two equal halves: Large Radar + Gold Score Ring | 6 Factor Tiles (no progress bars) */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: IOS_EASE }}
      >
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<Sparkles className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Edge score"
            right={
              <InsightChip tone="gold">
                {activeEdgeScore.tier}
              </InsightChip>
            }
          />

          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
            {/* Left Half: Large Gold Radar with Score in a Gold Ring */}
            <div className="flex flex-col justify-center rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-4">
              <EdgeRadar result={activeEdgeScore} hoveredKey={hoveredFactor} />
            </div>

            {/* Right Half: 6 Factor Tiles (each: icon + small ring, fixed-height hover reveal, zero progress bars) */}
            <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3">
              {activeEdgeScore.metrics.map((metric: EdgeScoreMetric) => {
                const { icon, tone } = factorIconAndTone(metric.key);
                const tileId = `factor:${metric.key}`;
                const isTouchOpen = touchOpenId === tileId;

                return (
                  <div
                    key={metric.key}
                    tabIndex={0}
                    role="group"
                    aria-label={`${metric.label}: ${metric.rawDisplay}, score ${metric.score}`}
                    data-strat-reveal={tileId}
                    data-open={isTouchOpen ? "true" : undefined}
                    onMouseEnter={() => setHoveredFactor(metric.key)}
                    onMouseLeave={() => setHoveredFactor((cur) => (cur === metric.key ? null : cur))}
                    onFocus={() => setHoveredFactor(metric.key)}
                    onBlur={() => setHoveredFactor((cur) => (cur === metric.key ? null : cur))}
                    onClick={() => handleTouchToggle(tileId)}
                    className="disc-reveal flex h-full cursor-default flex-col justify-between rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-3.5 outline-none"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="disc-caps text-[10.5px] font-medium leading-tight text-faint">
                        {metric.label}
                      </span>
                      <InsightIconCircle tone={tone} size="sm">
                        {icon}
                      </InsightIconCircle>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="num text-[17px] font-semibold tracking-tight text-ink">
                        {metric.rawDisplay}
                      </span>
                      <ScoreRing
                        score={metric.score}
                        size={36}
                        stroke={3}
                        dimmed={!activeEdgeScore.isReliable}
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

      {/* 4. THREE EQUAL CARDS — Where it works | Checklist | Recent trades */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
        {/* Card A: Where it works */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.12, ease: IOS_EASE }}
          className="flex"
        >
          <InsightSectionCard className="flex w-full flex-col">
            <InsightSectionHeader
              icon={<IconPie className="h-3.5 w-3.5" />}
              iconTone="teal"
              title="Where it works"
              right={
                <div
                  role="tablist"
                  aria-label="Slice dimension"
                  className="inline-flex shrink-0 flex-nowrap items-center gap-0.5 rounded-full border border-line bg-[var(--inset-bg)] p-0.5"
                >
                  {STRATEGY_SLICES.map((opt) => {
                    const active = sliceKind === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={opt.label}
                        title={opt.label}
                        onClick={() => {
                          if (!active) haptic.selection();
                          setSliceKind(opt.id);
                          setShowAllSlices(false);
                        }}
                        className={cn(
                          "grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors",
                          active
                            ? "bg-gold-strong text-on-gold"
                            : "text-muted hover:text-ink",
                        )}
                      >
                        {opt.icon}
                      </button>
                    );
                  })}
                </div>
              }
            />

            {sliceRows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-10 text-[13px] text-faint">
                No data for this slice.
              </div>
            ) : (
              <div className="flex flex-1 flex-col justify-between gap-3">
                <WhereItWorksDonut
                  slices={sliceRows.map((r) => ({
                    key: r.key,
                    label: r.label,
                    value: unit === "r" ? r.totalR : r.netPnl,
                    trades: r.trades,
                    winRate: r.winRate,
                  }))}
                  formatVal={(v) => fmtVal(v)}
                />

                <div className="space-y-1.5">
                  {visibleSlices.map((row, idx) => {
                    const val = unit === "r" ? row.totalR : row.netPnl;
                    const rowId = `slice:${sliceKind}:${row.key}`;
                    const isTouchOpen = touchOpenId === rowId;
                    const dotOpacity = DONUT_OPACITIES[idx % DONUT_OPACITIES.length]!;

                    return (
                      <div
                        key={row.key}
                        tabIndex={0}
                        role="group"
                        aria-label={`${row.label}: ${fmtVal(val)}, ${row.trades} trades, ${Math.round(row.winRate * 100)}% win`}
                        data-strat-reveal={rowId}
                        data-open={isTouchOpen ? "true" : undefined}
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
                          <span className={cn("num font-semibold", moneyTone(val))}>
                            {fmtVal(val)}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {sliceRows.length > MAX_SLICE_PREVIEW && (
                    <div className="pt-1 text-right">
                      <button
                        type="button"
                        onClick={() => setShowAllSlices((v) => !v)}
                        className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
                      >
                        {showAllSlices ? "Top 3" : `Show all (${sliceRows.length})`}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </InsightSectionCard>
        </motion.div>

        {/* Card B: Checklist (top 3 with icon + 1 chip; no bogus impact when either group is empty) */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.14, ease: IOS_EASE }}
          className="flex"
        >
          <InsightSectionCard className="flex w-full flex-col">
            <InsightSectionHeader
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              iconTone="violet"
              title="Checklist"
              right={
                discipline.checklistImpact.length > MAX_CHECKLIST_PREVIEW ? (
                  <button
                    type="button"
                    onClick={() => setShowAllChecklist((v) => !v)}
                    className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
                  >
                    {showAllChecklist
                      ? "Top 3"
                      : `Show all (${discipline.checklistImpact.length})`}
                  </button>
                ) : undefined
              }
            />

            {discipline.checklistImpact.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-10 text-center text-[13px] text-faint">
                No checklist items recorded.
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-2">
                {visibleChecklist.map((row) => {
                  const rowId = `chk:${row.label}`;
                  const isTouchOpen = touchOpenId === rowId;
                  const hasImpact = row.diffPct !== null;
                  const chipLabel = hasImpact
                    ? row.diffPct! > 0
                      ? `+${row.diffPct}%`
                      : `${row.diffPct}%`
                    : "—";
                  const chipTone: InsightTone =
                    hasImpact && row.diffPct! > 0 ? "gold" : "neutral";
                  const hoverDetail =
                    row.skippedCount === 0
                      ? `${row.followedCount}/${row.totalCount} kept`
                      : row.followedCount === 0
                        ? `0/${row.totalCount} kept`
                        : `${row.followedCount}/${row.totalCount}`;

                  return (
                    <div
                      key={row.label}
                      tabIndex={0}
                      role="group"
                      aria-label={`${row.label}: ${hasImpact ? chipLabel : "no comparison"}, ${hoverDetail}`}
                      data-strat-reveal={rowId}
                      data-open={isTouchOpen ? "true" : undefined}
                      onClick={() => handleTouchToggle(rowId)}
                      className="disc-reveal flex cursor-default items-center justify-between gap-2.5 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5 text-[13px] outline-none"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <InsightIconCircle tone="violet" size="sm">
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </InsightIconCircle>
                        <span className="truncate font-semibold text-ink">{row.label}</span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="disc-inline-reveal">
                          <span className="num pr-0.5 text-[11px] font-medium text-muted">
                            {hoverDetail}
                          </span>
                        </span>
                        <InsightChip tone={chipTone}>{chipLabel}</InsightChip>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </InsightSectionCard>
        </motion.div>

        {/* Card C: Recent trades (last 5: direction arrow, symbol, date, P&L; "Show all" for rest) */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.16, ease: IOS_EASE }}
          className="flex"
        >
          <InsightSectionCard className="flex w-full flex-col">
            <InsightSectionHeader
              icon={<IconTrend className="h-3.5 w-3.5" />}
              iconTone="blue"
              title="Recent trades"
              right={
                recentTradesAll.length > MAX_RECENT_PREVIEW ? (
                  <button
                    type="button"
                    onClick={() => setShowAllTrades((v) => !v)}
                    className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
                  >
                    {showAllTrades ? "Last 5" : `Show all (${recentTradesAll.length})`}
                  </button>
                ) : undefined
              }
            />

            {recentTradesAll.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-10 text-[13px] text-faint">
                No trades recorded.
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-2">
                {visibleTrades.map((t) => {
                  const hasR = t.rr != null && Number.isFinite(t.rr);
                  const isLong = t.direction === "long";
                  const hoverDetail =
                    unit === "currency" && hasR
                      ? fmtR(t.rr!)
                      : t.entryTime
                        ? t.entryTime
                        : isLong
                          ? "Long"
                          : "Short";

                  return (
                    <Link
                      key={t.id}
                      href={`/journal?date=${t.date}`}
                      className="disc-reveal flex items-center justify-between gap-2.5 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5 text-[13px] outline-none"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <InsightIconCircle tone={isLong ? "teal" : "violet"} size="sm">
                          {isLong ? (
                            <IconArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <IconArrowDownRight className="h-3.5 w-3.5" />
                          )}
                        </InsightIconCircle>
                        <span className="truncate font-semibold text-ink">{t.instrument}</span>
                        <span className="num shrink-0 text-[11.5px] text-faint">
                          {formatShortDate(t.date)}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="disc-inline-reveal">
                          <span className="num pr-0.5 text-[11px] font-medium text-muted">
                            {hoverDetail}
                          </span>
                        </span>
                        <span className={cn("num font-semibold", moneyTone(t.pnl))}>
                          {unit === "r"
                            ? hasR
                              ? fmtR(t.rr!)
                              : "—"
                            : t.pnl === 0
                              ? formatMoney(0, currency)
                              : formatSignedMoney(t.pnl, currency, { compact: true })}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </InsightSectionCard>
        </motion.div>
      </div>

      {replayCards}
    </div>
  );
}

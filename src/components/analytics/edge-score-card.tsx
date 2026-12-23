"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  computeEdgeScore,
  type EdgeScoreMetric,
  type EdgeScoreMetricKey,
  type EdgeScoreResult,
  type EdgeScoreTradeLike,
} from "@/lib/edge-score";
import { cn } from "@/lib/utils";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;
const BEACON_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.55 } as const;

/* ------------------------------------------------------------------ */
/*  6-Axis Gold & White Radar Chart (custom SVG, zero label clipping)  */
/* ------------------------------------------------------------------ */

const RADAR_W = 360;
const RADAR_H = 296;
const CX = 180;
const CY = 148;
const RADIUS = 92;
const LABEL_RADIUS = 114;
const RINGS = [0.25, 0.5, 0.75, 1] as const;

function polar(angleRad: number, r: number): { x: number; y: number } {
  return {
    x: CX + r * Math.cos(angleRad),
    y: CY + r * Math.sin(angleRad),
  };
}

function axisAngle(index: number, count: number): number {
  return -Math.PI / 2 + (index * 2 * Math.PI) / count;
}

function EdgeRadarChart({
  metrics,
  activeKey,
  compact = false,
  onHover,
  onPin,
}: {
  metrics: EdgeScoreMetric[];
  activeKey: EdgeScoreMetricKey | null;
  compact?: boolean;
  onHover: (key: EdgeScoreMetricKey | null) => void;
  onPin: (key: EdgeScoreMetricKey) => void;
}) {
  const reduce = useReducedMotion();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const count = metrics.length;

  const vertexPoints = useMemo(
    () =>
      metrics.map((m, i) => {
        const angle = axisAngle(i, count);
        const r = (Math.max(4, m.score) / 100) * RADIUS;
        return { metric: m, index: i, angle, pt: polar(angle, r) };
      }),
    [metrics, count],
  );

  const polygonPoints = useMemo(
    () => vertexPoints.map((v) => `${v.pt.x.toFixed(1)},${v.pt.y.toFixed(1)}`).join(" "),
    [vertexPoints],
  );

  const zeroPoints = useMemo(() => metrics.map(() => `${CX},${CY}`).join(" "), [metrics]);

  const activeVertex = useMemo(
    () => vertexPoints.find((v) => v.metric.key === activeKey) ?? null,
    [vertexPoints, activeKey],
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || count === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const sx = ((e.clientX - rect.left) / rect.width) * RADAR_W;
    const sy = ((e.clientY - rect.top) / rect.height) * RADAR_H;
    const dx = sx - CX;
    const dy = sy - CY;
    const dist = Math.hypot(dx, dy);

    if (dist < 14 || dist > LABEL_RADIUS + 26) {
      return;
    }

    // Map pointer angle to the closest vertex seamlessly with zero dead zones
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const sector = (Math.PI * 2) / count;
    const idx = Math.round(angle / sector) % count;
    const next = vertexPoints[idx]?.metric.key ?? null;
    if (next && next !== activeKey) {
      onHover(next);
    }
  };

  // Position the floating glass callout slightly outside the hovered vertex
  const calloutPos = useMemo(() => {
    if (!activeVertex) return null;
    const dist = Math.hypot(activeVertex.pt.x - CX, activeVertex.pt.y - CY);
    const offsetR = Math.min(RADIUS + 18, dist + 28);
    const raw = polar(activeVertex.angle, offsetR);
    return {
      xPct: (raw.x / RADAR_W) * 100,
      yPct: (raw.y / RADAR_H) * 100,
    };
  }, [activeVertex]);

  return (
    <div
      className="relative flex items-center justify-center"
      onMouseLeave={() => onHover(null)}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${RADAR_W} ${RADAR_H}`}
        onPointerMove={handlePointerMove}
        className={cn(
          "h-auto w-full cursor-pointer select-none overflow-visible",
          compact ? "max-w-[292px]" : "max-w-[348px]",
        )}
        role="img"
        aria-label="Edge Score 6-axis radar chart"
      >
        <defs>
          <radialGradient id="edge-radar-fill" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="var(--gold-strong)" stopOpacity="0.32" />
            <stop offset="100%" stopColor="var(--gold)" stopOpacity="0.08" />
          </radialGradient>
          <radialGradient id="edge-active-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--gold-strong)" stopOpacity="0.45" />
            <stop offset="55%" stopColor="var(--gold)" stopOpacity="0.14" />
            <stop offset="100%" stopColor="var(--gold)" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Concentric hexagonal grid rings */}
        {RINGS.map((frac) => {
          const pts = metrics
            .map((_, i) => {
              const p = polar(axisAngle(i, count), RADIUS * frac);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(" ");
          return (
            <polygon
              key={frac}
              points={pts}
              fill="none"
              stroke="var(--line)"
              strokeWidth={frac === 1 ? 1.05 : 0.8}
              strokeOpacity={frac === 1 ? 0.85 : 0.55}
            />
          );
        })}

        {/* Quiet uniform radial grid lines — stay calm on hover */}
        {metrics.map((m, i) => {
          const end = polar(axisAngle(i, count), RADIUS);
          return (
            <line
              key={m.key}
              x1={CX}
              y1={CY}
              x2={end.x}
              y2={end.y}
              stroke="var(--line)"
              strokeWidth={0.8}
              strokeOpacity={0.5}
            />
          );
        })}

        {/* Gold score polygon */}
        <motion.polygon
          initial={reduce ? false : { points: zeroPoints, opacity: 0 }}
          animate={{ points: polygonPoints, opacity: 1 }}
          transition={{ duration: reduce ? 0 : 0.55, ease: IOS_EASE }}
          fill="url(#edge-radar-fill)"
          stroke="var(--gold-strong)"
          strokeWidth={1.9}
          strokeLinejoin="round"
        />

        {/* Refined static vertex dots */}
        {vertexPoints.map(({ metric: m, pt }) => {
          const isActive = activeKey === m.key;
          return (
            <g
              key={m.key}
              className="cursor-pointer"
              onMouseEnter={() => onHover(m.key)}
              onClick={() => onPin(m.key)}
            >
              <circle cx={pt.x} cy={pt.y} r={18} fill="transparent" />
              <motion.circle
                cx={pt.x}
                cy={pt.y}
                animate={{
                  r: isActive ? 4.2 : 2.9,
                  opacity: activeKey && !isActive ? 0.5 : 1,
                }}
                transition={{ duration: reduce ? 0 : 0.28, ease: IOS_EASE }}
                fill="var(--gold-strong)"
                stroke="var(--surface)"
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {/* Single gliding Apple-style focus beacon that morphs smoothly between vertices */}
        <AnimatePresence>
          {activeVertex && (
            <motion.g
              key="edge-radar-beacon"
              initial={
                reduce
                  ? false
                  : {
                      x: activeVertex.pt.x,
                      y: activeVertex.pt.y,
                      opacity: 0,
                      scale: 0.65,
                    }
              }
              animate={{
                x: activeVertex.pt.x,
                y: activeVertex.pt.y,
                opacity: 1,
                scale: 1,
              }}
              exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.16, ease: IOS_EASE } }}
              transition={reduce ? { duration: 0 } : BEACON_SPRING}
              className="pointer-events-none"
            >
              {/* Soft radial gold bloom */}
              <circle cx={0} cy={0} r={20} fill="url(#edge-active-glow)" />
              {/* Crisp outer focus ring */}
              <circle
                cx={0}
                cy={0}
                r={10.5}
                fill="var(--gold-strong)"
                fillOpacity={0.12}
                stroke="var(--gold-strong)"
                strokeOpacity={0.55}
                strokeWidth={1.1}
              />
              {/* Bright precision center dot */}
              <circle
                cx={0}
                cy={0}
                r={4.6}
                fill="var(--gold-strong)"
                stroke="var(--surface)"
                strokeWidth={1.8}
              />
            </motion.g>
          )}
        </AnimatePresence>

        {/* Clean axis labels positioned cleanly outside outer hexagon */}
        {vertexPoints.map(({ metric: m, angle }) => {
          const lp = polar(angle, LABEL_RADIUS);
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const anchor: "start" | "middle" | "end" =
            Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
          const dy = sin < -0.6 ? -3 : sin > 0.6 ? 11 : 4;
          const isActive = activeKey === m.key;

          return (
            <text
              key={m.key}
              x={lp.x}
              y={lp.y + dy}
              textAnchor={anchor}
              onMouseEnter={() => onHover(m.key)}
              onClick={() => onPin(m.key)}
              className={cn(
                "cursor-pointer text-[11px] font-medium transition-[fill,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                isActive
                  ? "fill-[var(--gold-deep)] dark:fill-[var(--gold)]"
                  : activeKey
                    ? "fill-[var(--muted)] opacity-55"
                    : "fill-[var(--muted)]",
              )}
            >
              {m.shortLabel}
            </text>
          );
        })}
      </svg>

      {/* Smoothly gliding frosted-glass value pill */}
      <AnimatePresence>
        {activeVertex && calloutPos && (
          <motion.div
            key="edge-radar-callout"
            initial={
              reduce
                ? false
                : {
                    left: `${calloutPos.xPct}%`,
                    top: `${calloutPos.yPct}%`,
                    opacity: 0,
                    scale: 0.9,
                  }
            }
            animate={{
              left: `${calloutPos.xPct}%`,
              top: `${calloutPos.yPct}%`,
              opacity: 1,
              scale: 1,
            }}
            exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.14, ease: IOS_EASE } }}
            transition={reduce ? { duration: 0 } : BEACON_SPRING}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-gold/35 bg-raised/90 px-2.5 py-1 shadow-[0_8px_24px_rgba(0,0,0,0.22)] backdrop-blur-md in-[[data-theme='light']]:shadow-[0_6px_18px_rgba(0,0,0,0.08)]"
          >
            <div className="flex items-center gap-1.5 text-[11px] leading-none">
              <span className="num font-semibold text-ink">
                {activeVertex.metric.rawDisplay}
              </span>
              <span className="h-2.5 w-px bg-line" />
              <span className="num font-semibold text-gold-deep dark:text-gold">
                {Math.round(activeVertex.metric.score)}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Edge Score Card (Analytics, Backtesting, Strategies, Lab)     */
/* ------------------------------------------------------------------ */

export function EdgeScoreCard({
  entries,
  startingBalance,
  result: providedResult,
  eyebrow = "Quality index",
  title = "Edge Score",
  subtitle,
  compact = false,
  stacked = false,
  requireReliable = false,
  surfaceClassName = "panel",
}: {
  entries?: readonly EdgeScoreTradeLike[];
  startingBalance?: number | null;
  result?: EdgeScoreResult;
  eyebrow?: string;
  title?: string;
  subtitle?: ReactNode;
  compact?: boolean;
  /** Force vertical stacking (ideal for narrow slide-over drawers/sheets). */
  stacked?: boolean;
  /** When true and < 5 closed trades, show a clean low-sample gate instead of an early radar. */
  requireReliable?: boolean;
  surfaceClassName?: string;
}) {
  const reduce = useReducedMotion();
  const computed = useMemo<EdgeScoreResult>(
    () =>
      providedResult ??
      computeEdgeScore(entries ?? [], { startingBalance }),
    [providedResult, entries, startingBalance],
  );
  const result = computed;

  const [hoveredKey, setHoveredKey] = useState<EdgeScoreMetricKey | null>(null);
  const [pinnedKey, setPinnedKey] = useState<EdgeScoreMetricKey | null>(null);
  const activeKey = hoveredKey ?? pinnedKey;
  const togglePin = (key: EdgeScoreMetricKey) => {
    setPinnedKey((prev) => (prev === key ? null : key));
  };

  const activeMetric = useMemo(
    () => result.metrics.find((m) => m.key === activeKey) ?? null,
    [result.metrics, activeKey],
  );

  if (result.tradeCount === 0 || (requireReliable && !result.isReliable)) {
    const remaining = Math.max(0, 5 - result.tradeCount);
    return (
      <section
        className={cn(surfaceClassName, compact ? "px-5 py-6" : "px-6 py-10", "text-center")}
        aria-label={title}
      >
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
          {eyebrow}
        </p>
        <div className="mt-1 flex items-center justify-center gap-2">
          <h2 className={cn("font-semibold tracking-[-0.02em] text-ink", compact ? "text-[15.5px]" : "text-[18px]")}>
            {title}
          </h2>
          <span className="num rounded-full border border-line bg-ink/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-muted">
            {result.tradeCount > 0 ? `${result.tradeCount}/5 trades` : "Need 5+ trades"}
          </span>
        </div>
        <p className="mt-2 text-[13px] text-muted">
          {result.tradeCount === 0
            ? "Close at least 5 trades to unlock your risk-adjusted Edge Score."
            : `Close ${remaining} more ${remaining === 1 ? "trade" : "trades"} to unlock a reliable Edge Score and 6-axis radar.`}
        </p>
      </section>
    );
  }

  const scorePct = Math.min(100, Math.max(0, result.score));

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: IOS_EASE }}
      className={cn(surfaceClassName, "overflow-hidden")}
      aria-label={title}
    >
      {/* Top Header */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 border-b border-line-soft",
          compact ? "px-5 py-3.5" : "px-5 py-4 sm:px-6",
        )}
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            {eyebrow}
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2
              className={cn(
                "truncate font-semibold tracking-[-0.02em] text-ink",
                compact ? "text-[15.5px]" : "text-[17px]",
              )}
            >
              {title}
            </h2>
            {subtitle && (
              <span className="num text-[12px] text-muted">{subtitle}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!result.isReliable && (
            <span className="num rounded-full border border-line bg-ink/[0.04] px-2.5 py-0.5 text-[11.5px] font-medium text-muted">
              Early read · {result.tradeCount}/5 trades
            </span>
          )}
          <span className="rounded-full border border-gold/30 bg-gold/[0.10] px-3 py-0.5 text-[12px] font-semibold text-gold-deep dark:text-gold">
            {result.tier}
          </span>
        </div>
      </div>

      {/* Body: Left Score + Radar | Right 2×3 Metric Breakdown */}
      <div
        className={cn(
          "grid grid-cols-1",
          !stacked && "lg:grid-cols-12 lg:items-center",
          compact ? "gap-5 p-4 sm:p-5" : "gap-6 p-5 sm:p-6",
        )}
      >
        {/* Left: Radar + Headline Readout */}
        <div className={cn("flex flex-col items-center", !stacked && "lg:col-span-5")}>
          <div className="flex w-full items-baseline justify-between gap-3 px-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  "kpi num font-semibold leading-none text-ink",
                  compact ? "text-[36px] sm:text-[42px]" : "text-[44px] sm:text-[50px]",
                )}
              >
                {result.score.toFixed(1)}
              </span>
              <span className="num text-[13.5px] font-medium text-faint">/ 100</span>
            </div>
            <span className="num text-[12px] text-faint">
              {result.tradeCount} {result.tradeCount === 1 ? "trade" : "trades"}
            </span>
          </div>

          {/* Slim Gold score track */}
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-line-soft">
            <motion.div
              className="h-full rounded-full bg-gold-strong"
              initial={reduce ? false : { width: 0 }}
              animate={{ width: `${scorePct}%` }}
              transition={{ duration: reduce ? 0 : 0.6, ease: IOS_EASE }}
            />
          </div>

          <div className="mt-2 w-full">
            <EdgeRadarChart
              metrics={result.metrics}
              activeKey={activeKey}
              compact={compact}
              onHover={setHoveredKey}
              onPin={togglePin}
            />
          </div>
        </div>

        {/* Right: 2×3 Metric Tiles + Interactive Inspector */}
        <div className={cn("flex flex-col gap-2.5", !stacked && "lg:col-span-7")}>
          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            onMouseLeave={() => setHoveredKey(null)}
          >
            {result.metrics.map((m) => {
              const isActive = activeKey === m.key;
              const isPinned = pinnedKey === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={isPinned}
                  onMouseEnter={() => setHoveredKey(m.key)}
                  onFocus={() => setHoveredKey(m.key)}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => togglePin(m.key)}
                  className={cn(
                    "group flex flex-col gap-1.5 rounded-[14px] border text-left transition-[border-color,background-color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] outline-none",
                    compact ? "px-3.5 py-2.5" : "px-4 py-3.5 gap-2",
                    isActive
                      ? "border-gold/45 bg-gold/[0.08] -translate-y-[1px]"
                      : "border-line-soft bg-white/[0.02] hover:border-line in-[[data-theme='light']]:bg-black/[0.02]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-ink">
                      {m.label}
                    </span>
                    <span className="num shrink-0 text-[11px] font-medium text-faint">
                      {m.weight}%
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        "kpi num font-semibold leading-none text-ink",
                        compact ? "text-[17px]" : "text-[20px]",
                      )}
                    >
                      {m.rawDisplay}
                    </span>
                    <span className="num text-[12px] font-semibold text-gold-deep dark:text-gold">
                      {Math.round(m.score)}
                      <span className="font-normal text-faint">/100</span>
                    </span>
                  </div>

                  <div className="h-1 overflow-hidden rounded-full bg-line-soft">
                    <div
                      className="h-full rounded-full bg-gold-strong transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
                      style={{ width: `${Math.min(100, Math.max(0, m.score))}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Quiet 1-line Inspector Bar */}
          <div className="flex min-h-[36px] flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line-soft bg-white/[0.02] px-3.5 py-2 text-[12px] in-[[data-theme='light']]:bg-black/[0.02]">
            {activeMetric ? (
              <>
                <span className="num font-medium text-ink">
                  {activeMetric.formulaNote}
                </span>
                <span className="text-muted">{activeMetric.hint}</span>
              </>
            ) : (
              <span className="text-faint">
                Hover or select any factor to inspect its formula and how to raise it.
              </span>
            )}
          </div>
        </div>
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/*  Compact Radial Pill for Home / Dashboard & Session Headers         */
/* ------------------------------------------------------------------ */

export function EdgeScoreMiniPill({
  score,
  tier,
  tradeCount,
  isReliable,
  label = "Edge",
}: {
  score: number;
  tier: string;
  tradeCount: number;
  isReliable?: boolean;
  label?: string;
}) {
  const reliable = isReliable ?? tradeCount >= 5;
  const size = 24;
  const stroke = 2.6;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = tradeCount > 0 && reliable ? Math.min(1, Math.max(0, score / 100)) : 0;

  return (
    <span
      title={
        tradeCount === 0
          ? "Close 5+ trades to compute Edge Score"
          : !reliable
            ? `Early sample (${tradeCount}/5 closed trades)`
            : `Edge Score ${score.toFixed(1)} · ${tier} (${tradeCount} trades)`
      }
      className="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-raised/90 pl-1.5 pr-3 text-[12px] font-medium text-ink transition-colors duration-150 hover:border-gold/45 hover:bg-raised"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90 shrink-0"
        aria-hidden
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--line)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--gold-strong)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - pct)}
        />
      </svg>
      <span className="text-muted">{label}</span>
      {tradeCount === 0 ? (
        <span className="num text-faint">—</span>
      ) : !reliable ? (
        <span className="num text-[11.5px] text-muted">{tradeCount}/5</span>
      ) : (
        <>
          <span className="num font-semibold text-gold-deep dark:text-gold">
            {Math.round(score)}
          </span>
          <span className="hidden text-[11px] text-faint sm:inline">· {tier}</span>
        </>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  Compact Inline Badge for Strategy Rows & Playbook Setup Cards      */
/* ------------------------------------------------------------------ */

export function EdgeScoreBadge({
  result,
  size = "sm",
  showLabel = false,
  showTier = false,
}: {
  result: EdgeScoreResult;
  size?: "xs" | "sm";
  showLabel?: boolean;
  showTier?: boolean;
}) {
  if (result.tradeCount === 0) {
    return (
      <span
        title="No closed trades yet"
        className={cn(
          "num inline-flex items-center rounded-full text-faint",
          size === "xs" ? "text-[11.5px]" : "text-[12px]",
        )}
      >
        —
      </span>
    );
  }

  if (!result.isReliable) {
    return (
      <span
        title={`Need 5+ trades for a reliable Edge Score (${result.tradeCount}/5)`}
        className={cn(
          "num inline-flex items-center gap-1 rounded-full border border-line-soft bg-ink/[0.03] font-medium text-faint",
          size === "xs" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-[11.5px]",
        )}
      >
        {showLabel && <span>Edge</span>}
        <span>—</span>
        <span className="opacity-80">· {result.tradeCount}/5</span>
      </span>
    );
  }

  return (
    <span
      title={`Edge Score ${result.score.toFixed(1)} · ${result.tier} (${result.tradeCount} trades)`}
      className={cn(
        "num inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold/[0.10] font-semibold text-gold-deep dark:text-gold",
        size === "xs" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-[12px]",
      )}
    >
      {showLabel && <span className="font-medium opacity-80">Edge</span>}
      <span>{Math.round(result.score)}</span>
      {showTier && <span className="font-medium opacity-80">· {result.tier}</span>}
    </span>
  );
}

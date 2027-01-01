"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatSignedMoney } from "@/lib/format";
import type { IntradayCurvePoint } from "@/lib/daily-note";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";

interface IntradayCurveProps {
  date: string;
  points: IntradayCurvePoint[];
  dayNetPnl: number;
  currency: CurrencyCode;
  hideBalances: boolean;
}

const WIDTH = 680;
const HEIGHT = 124;
const PAD_X = 20;
const PAD_Y = 18;

/** Parse "HH:MM" (24h) into minutes since midnight, or null if unparseable. */
function parseMinutes(hhmm: string | undefined): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function formatMinutes(totalMin: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function IntradayCurve({
  date,
  points,
  dayNetPnl,
  currency,
  hideBalances,
}: IntradayCurveProps) {
  const reduced = useReducedMotion();
  const [hoverTimer, setHoverTimer] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    setActiveIdx(null);
  }, [date]);

  useEffect(() => {
    return () => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
    };
  }, [hoverTimer]);

  const scheduleActive = useCallback(
    (idx: number | null, delay = 120) => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      if (idx === null || delay <= 0) {
        setHoverTimer(null);
        setActiveIdx(idx);
        return;
      }
      const id = window.setTimeout(() => setActiveIdx(idx), delay);
      setHoverTimer(id);
    },
    [hoverTimer],
  );

  const layout = useMemo(() => {
    if (points.length === 0) return null;

    const values = [0, ...points.map((p) => p.cumPnl)];
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = Math.max(1, maxV - minV);

    const innerW = WIDTH - PAD_X * 2;
    const innerH = HEIGHT - PAD_Y * 2;
    const toY = (v: number) => PAD_Y + (1 - (v - minV) / span) * innerH;
    const zeroY = toY(0);

    // Space points by real timestamp when available; fall back gracefully if timestamps are missing.
    const parsed = points.map((p) => parseMinutes(p.trade.entryTime));
    const allTimed = parsed.every((m): m is number => m !== null);

    let coords: { x: number; y: number }[];
    let startLabel: string;
    let endLabel: string;

    if (allTimed) {
      const mins = parsed as number[];
      const firstMin = mins[0];
      const lastMin = mins[mins.length - 1];
      const marketOpen = 9 * 60 + 30; // 09:30 NY
      const startMin = firstMin > marketOpen ? marketOpen : Math.max(0, firstMin - 15);
      const endMin = lastMin > startMin ? lastMin : startMin + 1;
      const timeSpan = Math.max(1, endMin - startMin);

      const toX = (m: number) => PAD_X + ((m - startMin) / timeSpan) * innerW;

      coords = [
        { x: toX(startMin), y: zeroY },
        ...points.map((p, i) => ({ x: toX(mins[i]), y: toY(p.cumPnl) })),
      ];
      startLabel = formatMinutes(startMin);
      endLabel = formatMinutes(lastMin);
    } else {
      const toX = (i: number) => PAD_X + (i / points.length) * innerW;
      coords = [
        { x: toX(0), y: zeroY },
        ...points.map((p, i) => ({ x: toX(i + 1), y: toY(p.cumPnl) })),
      ];
      startLabel = "09:30";
      endLabel = points[points.length - 1]?.timeLabel ?? "–";
    }

    const pathD = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");

    return { coords, zeroY, pathD, startLabel, endLabel };
  }, [points]);

  if (!layout) {
    return null;
  }

  const strokeColor = hideBalances
    ? "var(--gold)"
    : dayNetPnl > 0
      ? "var(--profit)"
      : dayNetPnl < 0
        ? "var(--loss)"
        : "var(--muted)";

  const activePoint = activeIdx !== null ? points[activeIdx] ?? null : null;
  const activeCoord = activeIdx !== null ? layout.coords[activeIdx + 1] ?? null : null;
  const tipPct = activeCoord ? Math.max(16, Math.min(84, (activeCoord.x / WIDTH) * 100)) : 50;

  return (
    <div
      className="relative"
      onMouseLeave={() => scheduleActive(null, 80)}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[112px] w-full overflow-visible sm:h-[124px]"
        role="img"
        aria-label={`Intraday P&L curve for ${points.length} ${points.length === 1 ? "trade" : "trades"}`}
      >
        {/* Zero line */}
        <line
          x1={PAD_X}
          y1={layout.zeroY}
          x2={WIDTH - PAD_X}
          y2={layout.zeroY}
          stroke="var(--line-strong)"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />

        {/* Curve path — draws once per date via clipPath so Safari never leaves a pathLength gap */}
        <defs>
          <clipPath id={`dn-curve-clip-${date}`}>
            <motion.rect
              key={date}
              x={0}
              y={0}
              height={HEIGHT}
              initial={reduced ? { width: WIDTH } : { width: 0 }}
              animate={{ width: WIDTH }}
              transition={{ duration: reduced ? 0.01 : 0.45, ease: [0.32, 0.72, 0, 1] }}
            />
          </clipPath>
        </defs>
        <path
          d={layout.pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          clipPath={`url(#dn-curve-clip-${date})`}
        />

        {/* Origin dot */}
        <circle
          cx={layout.coords[0].x}
          cy={layout.coords[0].y}
          r={3}
          fill="var(--line-strong)"
        />

        {/* Trade points: green for winners, red for losers */}
        {points.map((pt, i) => {
          const c = layout.coords[i + 1];
          const isHot = activeIdx === i;
          const dotColor = hideBalances
            ? "var(--gold)"
            : pt.pnl > 0
              ? "var(--profit)"
              : pt.pnl < 0
                ? "var(--loss)"
                : "var(--muted)";

          return (
            <g key={pt.trade.id}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 6.5 : 4.75}
                fill={dotColor}
                stroke="var(--surface)"
                strokeWidth="2"
                className="transition-[r] duration-150"
              />
              <circle
                cx={c.x}
                cy={c.y}
                r="18"
                fill="transparent"
                pointerEvents="all"
                tabIndex={0}
                role="button"
                aria-label={`${pt.timeLabel}, ${formatSignedMoney(pt.pnl, currency, { masked: hideBalances })}${pt.rr !== null ? `, ${pt.rr > 0 ? "+" : ""}${pt.rr}R` : ""}`}
                className="cursor-pointer outline-none"
                onMouseEnter={() => scheduleActive(i, 100)}
                onFocus={() => scheduleActive(i, 0)}
                onBlur={() => scheduleActive(null, 80)}
                onClick={(e) => {
                  e.stopPropagation();
                  scheduleActive(activeIdx === i ? null : i, 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setActiveIdx(null);
                  }
                }}
              />
            </g>
          );
        })}
      </svg>

      {/* Only the start and end times labelled (>= 15px) */}
      <div className="mt-2 flex items-center justify-between text-[15px] text-muted tabular">
        <span>{layout.startLabel}</span>
        <span>{layout.endLabel}</span>
      </div>

      {/* Hover / tap / focus popover: time, P&L, R — scales from anchor */}
      <AnimatePresence>
        {activePoint && (
          <motion.div
            key={activePoint.trade.id}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 4 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 2 }}
            transition={{ duration: reduced ? 0.01 : 0.16, ease: [0.32, 0.72, 0, 1] }}
            style={{
              left: `${tipPct}%`,
              transformOrigin: "50% 100%",
            }}
            className="pointer-events-none absolute -top-2 z-20 -translate-x-1/2 -translate-y-full rounded-2xl border border-line-strong bg-overlay px-4 py-2.5 shadow-overlay"
          >
            <div className="flex items-center gap-4 whitespace-nowrap text-[15px] tabular">
              <span className="font-medium text-muted">{activePoint.timeLabel}</span>
              <span
                className={cn(
                  "font-semibold",
                  hideBalances
                    ? "text-ink"
                    : activePoint.pnl > 0
                      ? "text-profit"
                      : activePoint.pnl < 0
                        ? "text-loss"
                        : "text-ink",
                )}
              >
                {formatSignedMoney(activePoint.pnl, currency, { masked: hideBalances })}
              </span>
              <span
                className={cn(
                  "font-medium",
                  activePoint.rr === null
                    ? "text-muted"
                    : activePoint.rr > 0
                      ? "text-profit"
                      : activePoint.rr < 0
                        ? "text-loss"
                        : "text-muted",
                )}
              >
                {activePoint.rr !== null
                  ? `${activePoint.rr > 0 ? "+" : ""}${activePoint.rr}R`
                  : "–"}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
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

const WIDTH = 440;
const HEIGHT = 68;
const PAD_X = 14;
const PAD_Y = 10;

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
    (idx: number | null, delay = 150) => {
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

  if (points.length === 0) {
    return (
      <div className="flex h-16 items-center justify-between border-y border-line-soft">
        <span className="text-[11px] font-medium text-muted">Curve (NY)</span>
        <span className="num text-[13px] text-muted">–</span>
      </div>
    );
  }

  const values = [0, ...points.map((p) => p.cumPnl)];
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const span = Math.max(1, maxV - minV);

  const innerW = WIDTH - PAD_X * 2;
  const innerH = HEIGHT - PAD_Y * 2;

  const toX = (i: number) => PAD_X + (i / points.length) * innerW;
  const toY = (v: number) => PAD_Y + (1 - (v - minV) / span) * innerH;

  const zeroY = toY(0);
  // Entire curve colour follows the day's result.
  const strokeColor = hideBalances
    ? "var(--gold)"
    : dayNetPnl > 0
      ? "var(--profit)"
      : dayNetPnl < 0
        ? "var(--loss)"
        : "var(--muted)";

  const coords = [
    { x: toX(0), y: zeroY },
    ...points.map((p, i) => ({ x: toX(i + 1), y: toY(p.cumPnl) })),
  ];

  const pathD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const activePoint = activeIdx !== null ? points[activeIdx] ?? null : null;
  const activeCoord = activeIdx !== null ? coords[activeIdx + 1] ?? null : null;
  const tipPct = activeCoord ? Math.max(18, Math.min(82, (activeCoord.x / WIDTH) * 100)) : 50;

  return (
    <div
      className="relative py-2"
      onMouseLeave={() => scheduleActive(null, 60)}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[68px] w-full overflow-visible"
        role="img"
        aria-label={`Intraday P&L curve for ${points.length} trades`}
      >
        {/* Zero line */}
        <line
          x1={PAD_X}
          y1={zeroY}
          x2={WIDTH - PAD_X}
          y2={zeroY}
          stroke="var(--line-strong)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Curve path (single colour matching day result, draws once per date) */}
        <motion.path
          key={date}
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduced ? { pathLength: 1 } : { pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
        />

        {/* Trade dots + accessible hit targets */}
        {points.map((pt, i) => {
          const c = coords[i + 1];
          const isHot = activeIdx === i;
          return (
            <g key={pt.trade.id}>
              <circle
                cx={c.x}
                cy={c.y}
                r={isHot ? 4.5 : 3}
                fill={strokeColor}
                stroke="var(--surface)"
                strokeWidth="1.5"
                className="transition-[r] duration-150"
              />
              <circle
                cx={c.x}
                cy={c.y}
                r="14"
                fill="transparent"
                pointerEvents="all"
                tabIndex={0}
                role="button"
                aria-label={`${pt.timeLabel} NY, ${formatSignedMoney(pt.pnl, currency, { masked: hideBalances })}`}
                className="cursor-pointer outline-none"
                onMouseEnter={() => scheduleActive(i, 150)}
                onFocus={() => scheduleActive(i, 0)}
                onBlur={() => scheduleActive(null, 60)}
                onClick={(e) => {
                  e.stopPropagation();
                  scheduleActive(i, 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setActiveIdx(null);
                }}
              />
            </g>
          );
        })}
      </svg>

      {/* Trade time labels row (NY timezone) */}
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="num">09:30 NY</span>
        <div className="flex flex-1 items-center justify-around gap-1">
          {points.length <= 6
            ? points.map((pt) => (
                <span key={pt.trade.id} className="num truncate text-[11px] text-muted">
                  {pt.timeLabel}
                </span>
              ))
            : (
              <span className="num text-[11px] text-muted">
                {points[0].timeLabel} – {points[points.length - 1].timeLabel}
              </span>
            )}
        </div>
      </div>

      {/* Hover / tap / focus popover: time, P&L, R */}
      <AnimatePresence>
        {activePoint && (
          <motion.div
            key={activePoint.trade.id}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 4 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 2 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
            style={{ left: `${tipPct}%` }}
            className="pointer-events-none absolute -top-1 z-20 -translate-x-1/2 -translate-y-full rounded-lg border border-line-strong bg-raised px-2.5 py-1.5 shadow-overlay"
          >
            <div className="flex items-center gap-3 whitespace-nowrap text-[11px]">
              <span className="num text-muted">{activePoint.timeLabel} NY</span>
              <span
                className={cn(
                  "num font-semibold",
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
              <span className="num text-muted">
                {activePoint.rr !== null ? `${activePoint.rr > 0 ? "+" : ""}${activePoint.rr}R` : "–"}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

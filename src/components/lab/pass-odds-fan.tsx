"use client";

import { useMemo } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { MonteCarloPath } from "@/lib/lab/monte-carlo";
import type { CurrencyCode } from "@/lib/types";
import { formatMoney } from "@/lib/format";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

const W = 760;
const H = 320;
const PAD_L = 14;
const PAD_R = 82;
const PAD_T = 22;
const PAD_B = 28;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

interface PassOddsFanProps {
  paths: MonteCarloPath[];
  targetUsd: number;
  maxDrawdownUsd: number;
  currency: CurrencyCode;
  runs?: number;
  simKey: string;
}

export function PassOddsFan({
  paths,
  targetUsd,
  maxDrawdownUsd,
  currency,
  runs = 1000,
  simKey,
}: PassOddsFanProps) {
  const reduce = useReducedMotion();

  const geometry = useMemo(() => {
    let maxDay = 10;
    let minVal = -maxDrawdownUsd;
    let maxVal = targetUsd;

    for (const p of paths) {
      if (p.points.length - 1 > maxDay) maxDay = p.points.length - 1;
      for (const v of p.points) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }

    const span = Math.max(1, maxVal - minVal);
    const padVal = span * 0.09;
    const domainMin = minVal - padVal;
    const domainMax = maxVal + padVal;
    const domainSpan = Math.max(1, domainMax - domainMin);

    const xOf = (day: number) => PAD_L + (day / maxDay) * PLOT_W;
    const yOf = (val: number) => PAD_T + ((domainMax - val) / domainSpan) * PLOT_H;

    // Layer order: open -> fail -> pass so passing trajectories read crisply on top
    const ordered = [
      ...paths.filter((p) => p.outcome === "open"),
      ...paths.filter((p) => p.outcome === "fail"),
      ...paths.filter((p) => p.outcome === "pass"),
    ];

    const polylines = ordered.map((p, idx) => {
      const d = p.points
        .map((v, day) => `${day === 0 ? "M" : "L"}${xOf(day).toFixed(1)},${yOf(v).toFixed(1)}`)
        .join(" ");
      const lastDay = p.points.length - 1;
      const lastVal = p.points[lastDay] ?? 0;
      return {
        id: `${p.outcome}-${idx}`,
        outcome: p.outcome,
        d,
        endX: xOf(lastDay),
        endY: yOf(lastVal),
      };
    });

    return {
      maxDay,
      yTarget: yOf(targetUsd),
      yFloor: yOf(-maxDrawdownUsd),
      yZero: yOf(0),
      polylines,
    };
  }, [paths, targetUsd, maxDrawdownUsd]);

  const midDay = Math.round(geometry.maxDay / 2);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-faint">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-profit" aria-hidden />
            Pass
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-loss" aria-hidden />
            Fail
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-muted/60" aria-hidden />
            Open
          </span>
        </div>
        <span className="num">
          {paths.length} paths · {runs.toLocaleString()} runs
        </span>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-line-soft bg-raised/45">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full select-none"
          role="img"
          aria-label="Monte Carlo equity fan chart"
        >
          {/* Subtle zero baseline */}
          <line
            x1={PAD_L}
            x2={W - PAD_R}
            y1={geometry.yZero}
            y2={geometry.yZero}
            stroke="var(--line-strong)"
            strokeWidth={1}
            strokeDasharray="2 3"
          />
          <text
            x={W - PAD_R + 8}
            y={geometry.yZero + 3.5}
            fill="var(--faint)"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
          >
            {formatMoney(0, currency)}
          </text>

          {/* Profit target dashed line */}
          <line
            x1={PAD_L}
            x2={W - PAD_R}
            y1={geometry.yTarget}
            y2={geometry.yTarget}
            stroke="var(--profit)"
            strokeOpacity={0.75}
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />
          <text
            x={W - PAD_R + 8}
            y={geometry.yTarget + 3.5}
            fill="var(--profit)"
            fontSize="10.5"
            fontWeight={600}
            fontFamily="var(--font-mono)"
          >
            +{formatMoney(targetUsd, currency)}
          </text>

          {/* Max drawdown floor dashed line */}
          <line
            x1={PAD_L}
            x2={W - PAD_R}
            y1={geometry.yFloor}
            y2={geometry.yFloor}
            stroke="var(--loss)"
            strokeOpacity={0.75}
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />
          <text
            x={W - PAD_R + 8}
            y={geometry.yFloor + 3.5}
            fill="var(--loss)"
            fontSize="10.5"
            fontWeight={600}
            fontFamily="var(--font-mono)"
          >
            -{formatMoney(maxDrawdownUsd, currency)}
          </text>

          {/* Simulated trajectory fan */}
          <motion.g
            key={simKey}
            initial={reduce ? false : { opacity: 0.25 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.32, ease: EASE_IOS }}
          >
            {geometry.polylines.map((p) => {
              const stroke =
                p.outcome === "pass"
                  ? "var(--profit)"
                  : p.outcome === "fail"
                    ? "var(--loss)"
                    : "var(--muted)";
              const opacity =
                p.outcome === "pass" ? 0.52 : p.outcome === "fail" ? 0.42 : 0.24;

              return (
                <g key={p.id}>
                  <path
                    d={p.d}
                    fill="none"
                    stroke={stroke}
                    strokeOpacity={opacity}
                    strokeWidth={1.35}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {p.outcome !== "open" && (
                    <circle
                      cx={p.endX}
                      cy={p.endY}
                      r={2.1}
                      fill={stroke}
                      fillOpacity={0.85}
                    />
                  )}
                </g>
              );
            })}
          </motion.g>

          {/* X-axis day ticks */}
          <text
            x={PAD_L}
            y={H - 8}
            fill="var(--faint)"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
          >
            Day 0
          </text>
          <text
            x={PAD_L + PLOT_W / 2}
            y={H - 8}
            textAnchor="middle"
            fill="var(--faint)"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
          >
            Day {midDay}
          </text>
          <text
            x={W - PAD_R}
            y={H - 8}
            textAnchor="end"
            fill="var(--faint)"
            fontSize="10.5"
            fontFamily="var(--font-mono)"
          >
            Day {geometry.maxDay}
          </text>
        </svg>
      </div>
    </div>
  );
}

"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

export type SparklineTone = "profit" | "loss" | "neutral" | "gold";

const TONE_VAR: Record<SparklineTone, string> = {
  profit: "var(--profit)",
  loss: "var(--loss)",
  neutral: "var(--muted)",
  gold: "var(--gold-strong)",
};

const W = 120;
const H = 48;
const PAD_X = 3;
const PAD_Y = 5;

/** Fritsch–Carlson monotone cubic path so tiny sparklines stay crisp without overshoot. */
function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => Math.round(v * 100) / 100;
  let d = `M${f(pts[0]![0])},${f(pts[0]![1])}`;
  if (n === 1) return d;
  if (n === 2) return `${d} L${f(pts[1]![0])},${f(pts[1]![1])}`;

  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1]![0] - pts[i]![0];
    m[i] = dx[i] !== 0 ? (pts[i + 1]![1] - pts[i]![1]) / dx[i]! : 0;
  }
  const t: number[] = new Array(n);
  t[0] = m[0]!;
  t[n - 1] = m[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    t[i] = m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i]!;
      t[i + 1] = k * b * m[i]!;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i]! / 3;
    d += ` C${f(pts[i]![0] + h)},${f(pts[i]![1] + t[i]! * h)} ${f(pts[i + 1]![0] - h)},${f(pts[i + 1]![1] - t[i + 1]! * h)} ${f(pts[i + 1]![0])},${f(pts[i + 1]![1])}`;
  }
  return d;
}

export function Sparkline({
  values,
  tone,
  className,
  label,
}: {
  /** Ordered numeric series (e.g. cumulative P&L or R over trades). */
  values: number[];
  /** Explicit semantic tone; when omitted, inferred from end vs start value. */
  tone?: SparklineTone;
  className?: string;
  label?: string;
}) {
  const reduce = useReducedMotion();
  const gradId = `sp-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;

  const resolvedTone: SparklineTone =
    tone ??
    (n < 2
      ? "neutral"
      : clean[n - 1]! > clean[0]!
        ? "profit"
        : clean[n - 1]! < clean[0]!
          ? "loss"
          : "neutral");
  const color = TONE_VAR[resolvedTone];

  if (n < 2) {
    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={cn("h-10 w-[104px] shrink-0 overflow-visible", className)}
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
      >
        <line
          x1={PAD_X}
          x2={W - PAD_X}
          y1={H / 2}
          y2={H / 2}
          stroke="var(--line-strong)"
          strokeWidth={1.25}
          strokeDasharray="2 4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const lo = Math.min(...clean);
  const hi = Math.max(...clean);
  const span = hi - lo || 1;
  const plotW = W - PAD_X * 2;
  const plotH = H - PAD_Y * 2;

  const xAt = (i: number) => PAD_X + (i / (n - 1)) * plotW;
  const yAt = (v: number) => PAD_Y + (1 - (v - lo) / span) * plotH;

  const pts: [number, number][] = clean.map((v, i) => [xAt(i), yAt(v)]);
  const line = monotonePath(pts);
  const area = `${line} L${xAt(n - 1)},${H - PAD_Y} L${xAt(0)},${H - PAD_Y} Z`;
  const crossesZero = lo < 0 && hi > 0;
  const last = pts[n - 1]!;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn("h-10 w-[104px] shrink-0 overflow-visible", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: color }} stopOpacity={0.2} />
          <stop offset="100%" style={{ stopColor: color }} stopOpacity={0} />
        </linearGradient>
      </defs>

      {crossesZero && (
        <line
          x1={PAD_X}
          x2={W - PAD_X}
          y1={yAt(0)}
          y2={yAt(0)}
          stroke="var(--line)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
      )}

      <motion.path
        d={area}
        fill={`url(#${gradId})`}
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.45, delay: reduce ? 0 : 0.1, ease: [0.32, 0.72, 0, 1] }}
      />

      <motion.path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduce ? 0 : 0.55, ease: [0.32, 0.72, 0, 1] }}
      />

      <circle cx={last[0]} cy={last[1]} r={2.25} fill={color} />
    </svg>
  );
}

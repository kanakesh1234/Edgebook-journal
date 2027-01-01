"use client";

import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Pill button — gold (primary) or glass (secondary)                   */
/* ------------------------------------------------------------------ */
export function PillButton({
  variant = "glass",
  size = "md",
  className,
  children,
  ...rest
}: {
  variant?: "gold" | "glass";
  size?: "md" | "sm";
  className?: string;
  children: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      data-variant={variant}
      data-size={size === "sm" ? "sm" : undefined}
      className={cn("ap-btn", className)}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Segmented capsule with a spring-sliding thumb                       */
/* ------------------------------------------------------------------ */
export function PillSegmented<T extends string>({
  label,
  layoutId,
  value,
  options,
  onChange,
}: {
  label: string;
  layoutId: string;
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (next: T) => void;
}) {
  const reduce = useReducedMotion();
  return (
    <div role="radiogroup" aria-label={label} className="ap-seg">
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => {
              if (!active) {
                haptic.selection();
                onChange(opt.id);
              }
            }}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="ap-thumb"
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 36, mass: 0.9 }}
              />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Metric tile — big value, tiny label                                 */
/* ------------------------------------------------------------------ */
export function MetricTile({
  label,
  value,
  sub,
  tone,
  accessory,
  className,
  style,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "profit" | "loss";
  accessory?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={cn("ap-tile ap-hover", className)} data-tone={tone} style={style}>
      <div className="flex items-start justify-between gap-2">
        <p className="ap-tile-label">{label}</p>
        {accessory}
      </div>
      <div>
        <p className="ap-tile-value">{value}</p>
        <p className="ap-tile-sub mt-1.5">{sub ?? "\u00a0"}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Ring — Apple-Watch style progress                                   */
/* ------------------------------------------------------------------ */
export function Ring({
  value,
  tone = "gold",
  size = 40,
  stroke = 5,
}: {
  /** 0 – 1 */
  value: number;
  tone?: "profit" | "loss" | "gold";
  size?: number;
  stroke?: number;
}) {
  const reduce = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const color = tone === "profit" ? "var(--profit)" : tone === "loss" ? "var(--loss)" : "var(--gold)";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="ap-ring-track" />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        initial={{ strokeDashoffset: reduce ? c * (1 - clamped) : c }}
        animate={{ strokeDashoffset: c * (1 - clamped) }}
        transition={{ duration: reduce ? 0 : 1.1, ease: [0.32, 0.72, 0, 1] }}
      />
    </svg>
  );
}

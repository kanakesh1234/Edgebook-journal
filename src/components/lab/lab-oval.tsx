"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Number that glides to its new value. Screen readers get the final text only. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotion();
  const fmt = useRef(format);
  fmt.current = format;
  const mv = useMotionValue(reduce ? value : 0);
  const [text, setText] = useState(() => format(reduce ? value : 0));

  useEffect(() => {
    if (reduce) {
      setText(fmt.current(value));
      return;
    }
    const unsub = mv.on("change", (v) => setText(fmt.current(v)));
    const controls = animate(mv, value, { duration: 0.9, ease: EASE });
    return () => {
      controls.stop();
      unsub();
    };
  }, [value, reduce, mv]);

  return (
    <>
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden>{text}</span>
    </>
  );
}

/**
 * Circular glass orb with a gold progress ring. `value` is 0–1.
 * Children are centred inside the orb.
 */
export function OrbGauge({
  value,
  tone,
  label,
  className,
  children,
}: {
  value: number;
  tone?: "profit" | "loss";
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const pct = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const stroke = tone === "loss" ? "var(--loss)" : tone === "profit" ? "var(--profit)" : "url(#orb-gold)";

  return (
    <div
      className={cn("ov-orb", className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
    >
      <svg viewBox="0 0 200 200" className="ov-orb-ring" aria-hidden>
        <defs>
          <linearGradient id="orb-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--gold-strong-hover)" />
            <stop offset="100%" stopColor="var(--gold-deep)" />
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" strokeOpacity="0.09" strokeWidth="7" />
        <motion.circle
          cx="100"
          cy="100"
          r="92"
          fill="none"
          stroke={stroke}
          strokeWidth="7"
          strokeLinecap="round"
          transform="rotate(-90 100 100)"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: pct }}
          transition={{ duration: reduce ? 0 : 1.1, delay: 0.15, ease: EASE }}
        />
      </svg>
      <div className="ov-orb-core">{children}</div>
    </div>
  );
}

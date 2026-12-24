"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Shared Icon Tint Tokens                                            */
/* ------------------------------------------------------------------ */

export type IconTint = "gold" | "emerald" | "rose" | "blue" | "violet" | "teal";

export const TINT_STYLE: Record<IconTint, CSSProperties> = {
  gold: {
    background: "var(--tone-amber-bg)",
    color: "var(--tone-amber)",
    border: "1px solid var(--tone-amber-border)",
  },
  emerald: {
    background: "var(--tone-emerald-bg)",
    color: "var(--tone-emerald)",
    border: "1px solid var(--tone-emerald-border)",
  },
  rose: {
    background: "var(--tone-rose-bg)",
    color: "var(--tone-rose)",
    border: "1px solid var(--tone-rose-border)",
  },
  blue: {
    background: "var(--tone-blue-bg)",
    color: "var(--tone-blue)",
    border: "1px solid var(--tone-blue-border)",
  },
  violet: {
    background: "var(--tone-violet-bg)",
    color: "var(--tone-violet)",
    border: "1px solid var(--tone-violet-border)",
  },
  teal: {
    background: "var(--tone-teal-bg)",
    color: "var(--tone-teal)",
    border: "1px solid var(--tone-teal-border)",
  },
};

/* ------------------------------------------------------------------ */
/*  Motion Hooks                                                       */
/* ------------------------------------------------------------------ */

/** Smooth one-shot count-up when visible; instant under reduced-motion. */
export function useCountUp(target: number, active: boolean, durationMs = 520): number {
  const reduce = useReducedMotion();
  const [val, setVal] = useState(target);
  const doneRef = useRef(false);

  useEffect(() => {
    if (reduce || !active || !Number.isFinite(target)) {
      setVal(target);
      return;
    }
    if (doneRef.current) {
      setVal(target);
      return;
    }
    doneRef.current = true;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(target * eased);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setVal(target);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, active, durationMs, reduce]);

  return val;
}

/** Observe element entrance once for scroll-triggered staggered rise-in. */
export function useRevealOnce(): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(Boolean(reduce));

  useEffect(() => {
    if (reduce) {
      setShown(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 60 && rect.bottom > -40) {
      setShown(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          obs.disconnect();
        }
      },
      { threshold: 0.01, rootMargin: "48px 0px 48px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [reduce]);

  return [ref, shown];
}

/* ------------------------------------------------------------------ */
/*  Click/Tap-Only Clamped Glass Info Popover                          */
/* ------------------------------------------------------------------ */

export interface InfoPopoverPayload {
  id: string;
  title: string;
  badge?: string;
  description?: string;
  rows?: Array<{ label: string; value: string; tone?: "profit" | "loss" | "gold" | "neutral" }>;
  anchorRect: DOMRect;
}

export function ClampedInfoPopover({
  payload,
  onClose,
}: {
  payload: InfoPopoverPayload | null;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!payload) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = () => onClose();
    const onScroll = () => onClose();
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll);
    };
  }, [payload, onClose]);

  if (!mounted) return null;

  const width = 264;
  const estHeight = payload?.rows?.length ? 168 : 118;
  let left = 16;
  let top = 16;
  let placedAbove = true;

  if (payload && typeof window !== "undefined") {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = payload.anchorRect;
    const center = r.left + r.width / 2;
    left = Math.max(12, Math.min(vw - width - 12, center - width / 2));

    const spaceAbove = r.top - 12;
    const spaceBelow = vh - r.bottom - 12;
    if (spaceAbove >= estHeight || spaceAbove >= spaceBelow) {
      top = Math.max(12, r.top - estHeight - 10);
      placedAbove = true;
    } else {
      top = Math.min(vh - estHeight - 12, r.bottom + 10);
      placedAbove = false;
    }
  }

  return createPortal(
    <AnimatePresence>
      {payload ? (
        <motion.div
          key={payload.id}
          role="dialog"
          aria-label={payload.title}
          onPointerDown={(e) => e.stopPropagation()}
          initial={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.96, y: placedAbove ? 6 : -6 }
          }
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.96, y: placedAbove ? 4 : -4 }
          }
          transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          style={{
            position: "fixed",
            left,
            top,
            width,
            zIndex: 95,
          }}
          className="of-popover rounded-2xl px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
              {payload.title}
            </p>
            {payload.badge ? (
              <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10.5px] font-semibold text-gold">
                {payload.badge}
              </span>
            ) : null}
          </div>

          {payload.description ? (
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
              {payload.description}
            </p>
          ) : null}

          {payload.rows && payload.rows.length > 0 ? (
            <div className="mt-2.5 space-y-1.5">
              {payload.rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 text-[11.5px]">
                  <span className="truncate text-faint">{row.label}</span>
                  <span
                    className={cn(
                      "num shrink-0 font-semibold",
                      row.tone === "profit"
                        ? "text-profit"
                        : row.tone === "loss"
                          ? "text-loss"
                          : row.tone === "gold"
                            ? "text-gold"
                            : "text-ink",
                    )}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** Small (i) button: opens details ONLY on click or tap (never on hover). */
export function CardInfoButton({
  id,
  title,
  badge,
  description,
  rows,
  activeId,
  onToggle,
}: {
  id: string;
  title: string;
  badge?: string;
  description?: string;
  rows?: InfoPopoverPayload["rows"];
  activeId: string | null;
  onToggle: (p: InfoPopoverPayload | null) => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const isOpen = activeId === id;

  return (
    <button
      ref={btnRef}
      type="button"
      aria-label={`Details about ${title}`}
      aria-expanded={isOpen}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (isOpen) {
          onToggle(null);
          return;
        }
        const el = btnRef.current;
        if (!el) return;
        onToggle({
          id,
          title,
          badge,
          description,
          rows,
          anchorRect: el.getBoundingClientRect(),
        });
      }}
      className={cn(
        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors",
        isOpen
          ? "bg-gold/15 text-gold"
          : "text-faint hover:bg-ink/[0.06] hover:text-ink",
      )}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 7.3v3.5" strokeLinecap="round" />
        <circle cx="8" cy="5" r="0.7" fill="currentColor" stroke="none" />
      </svg>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  OrderFlowCard (layered surface + 40ms staggered rise-in)           */
/* ------------------------------------------------------------------ */

export function OrderFlowCard({
  index,
  className,
  children,
  "aria-label": ariaLabel,
}: {
  index: number;
  className?: string;
  children: (visible: boolean) => ReactNode;
  "aria-label"?: string;
}) {
  const [revealRef, visible] = useRevealOnce();
  const reduce = useReducedMotion();
  const delayMs = (index % 5) * 40;

  return (
    <div
      ref={revealRef}
      className="h-full"
      style={
        reduce
          ? undefined
          : {
              opacity: visible ? 1 : 0,
              transform: visible ? "translate3d(0, 0, 0)" : "translate3d(0, 14px, 0)",
              transition: `opacity 210ms cubic-bezier(0.2, 0.8, 0.2, 1) ${delayMs}ms, transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1) ${delayMs}ms`,
            }
      }
    >
      <section
        tabIndex={0}
        aria-label={ariaLabel}
        className={cn("of-card h-full", className)}
      >
        {children(visible)}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Animated Win-Rate / Metric Ring                                    */
/* ------------------------------------------------------------------ */

export function MetricRing({
  pct,
  size = 50,
  stroke = 4.2,
  color,
  visible,
  label,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  color: string;
  visible: boolean;
  label?: string;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = visible ? c * (1 - clamped / 100) : c;
  const shownNum = useCountUp(Math.round(clamped), visible, 520);

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="ap-ring-track"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={reduce ? c * (1 - clamped / 100) : offset}
          style={{
            transition: reduce ? undefined : "stroke-dashoffset 560ms cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="num text-[12px] font-semibold leading-none text-ink">
          {Math.round(shownNum)}%
        </span>
        {label ? <span className="mt-0.5 text-[8.5px] font-medium text-faint">{label}</span> : null}
      </div>
    </div>
  );
}

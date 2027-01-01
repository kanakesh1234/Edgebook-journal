"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import type { PayoutMood } from "@/lib/backtesting/payout-simulator/types";

/* ------------------------------------------------------------------ */
/*  Apple SF-Symbol-inspired crisp icons & colored network emblems     */
/* ------------------------------------------------------------------ */

export function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M10 2.2 4 4.7v4.9c0 4 2.5 7.4 6 8.6 3.5-1.2 6-4.6 6-8.6V4.7L10 2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="m7.3 10.1 1.8 1.8 3.7-3.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WalletIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <rect
        x="2.5"
        y="4.5"
        width="15"
        height="11.5"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M13 10.25h4.5M14.5 10.25h.01"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M5.5 4.5V4a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function ArrowsSwapIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M4 7h11m0 0-3-3m3 3-3 3M16 13H5m0 0 3-3m-3 3 3 3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ClockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M10 6.2V10l2.6 1.6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SparkleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M10 2.5 11.7 7.6 16.8 9.3l-5.1 1.7L10 16.1l-1.7-5.1-5.1-1.7 5.1-1.7L10 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AlertIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M8.86 3.5a1.3 1.3 0 0 1 2.28 0l6.1 10.9a1.3 1.3 0 0 1-1.14 1.93H3.9a1.3 1.3 0 0 1-1.14-1.93l6.1-10.9Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M10 7.7v3.6M10 13.7h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function FastForwardIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M3.5 5.5 9.5 10l-6 4.5v-9ZM10.5 5.5 16.5 10l-6 4.5v-9Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InfoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 9v4.2M10 6.5h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function BankIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <path
        d="M3 7.5 10 3.5l7 4M4.5 7.5v7M8.2 7.5v7M11.8 7.5v7M15.5 7.5v7M3 16.5h14"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden>
      <rect x="4.5" y="9" width="11" height="8" rx="2.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 9V6.8a3 3 0 0 1 6 0V9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function NetworkBadge({ id, size = "md" }: { id: string; size?: "sm" | "md" }) {
  const key = id.toLowerCase();
  const dim = size === "sm" ? "h-5 w-5 text-[9px]" : "h-7 w-7 text-[10.5px]";

  if (key.includes("arb")) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
          dim,
        )}
        style={{ background: "linear-gradient(135deg, #28A0F0 0%, #1B6EC2 100%)" }}
        aria-hidden
      >
        A
      </span>
    );
  }
  if (key.includes("base")) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
          dim,
        )}
        style={{ background: "linear-gradient(135deg, #2B6BFF 0%, #0042D6 100%)" }}
        aria-hidden
      >
        B
      </span>
    );
  }
  if (key.includes("eth") || key.includes("erc")) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
          dim,
        )}
        style={{ background: "linear-gradient(135deg, #7C92F5 0%, #4E60C9 100%)" }}
        aria-hidden
      >
        Ξ
      </span>
    );
  }
  if (key.includes("poly") || key.includes("matic")) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
          dim,
        )}
        style={{ background: "linear-gradient(135deg, #9B64F7 0%, #6D28D9 100%)" }}
        aria-hidden
      >
        P
      </span>
    );
  }
  if (key.includes("sol")) {
    return (
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
          dim,
        )}
        style={{ background: "linear-gradient(135deg, #9945FF 0%, #14F195 100%)" }}
        aria-hidden
      >
        S
      </span>
    );
  }
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold text-white shadow-sm",
        dim,
      )}
      style={{ background: "linear-gradient(135deg, #2775CA 0%, #1A5294 100%)" }}
      aria-hidden
    >
      $
    </span>
  );
}

export const MOOD_META: Record<
  PayoutMood,
  { label: string; dot: string; activeBg: string; activeBorder: string; activeText: string }
> = {
  calm: {
    label: "Calm",
    dot: "bg-[var(--tone-blue)]",
    activeBg: "bg-[var(--tone-blue-bg)]",
    activeBorder: "border-[var(--tone-blue-border)]",
    activeText: "text-[var(--tone-blue)]",
  },
  confident: {
    label: "Confident",
    dot: "bg-gold",
    activeBg: "bg-[var(--tone-amber-bg)]",
    activeBorder: "border-[var(--tone-amber-border)]",
    activeText: "text-[var(--tone-amber)]",
  },
  relieved: {
    label: "Relieved",
    dot: "bg-[var(--tone-emerald)]",
    activeBg: "bg-[var(--tone-emerald-bg)]",
    activeBorder: "border-[var(--tone-emerald-border)]",
    activeText: "text-[var(--tone-emerald)]",
  },
  anxious: {
    label: "Anxious",
    dot: "bg-[var(--tone-amber)]",
    activeBg: "bg-[var(--tone-amber-bg)]",
    activeBorder: "border-[var(--tone-amber-border)]",
    activeText: "text-[var(--tone-amber)]",
  },
  impatient: {
    label: "Impatient",
    dot: "bg-[var(--tone-rose)]",
    activeBg: "bg-[var(--tone-rose-bg)]",
    activeBorder: "border-[var(--tone-rose-border)]",
    activeText: "text-[var(--tone-rose)]",
  },
};

/** Apple-style frosted click/tap popover for secondary details so screens stay crisp. */
export function HoverPopover({
  trigger,
  content,
  align = "right",
}: {
  trigger: ReactNode;
  content: ReactNode;
  align?: "left" | "right" | "center";
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onScroll = () => setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className="relative inline-flex"
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
    >
      {trigger}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 460, damping: 32 }}
            className={cn(
              "absolute bottom-full z-30 mb-2 w-64 rounded-[16px] border border-line bg-[var(--popover-bg)] p-3.5 text-[12px] leading-relaxed text-ink shadow-[var(--popover-shadow)] backdrop-blur-xl dark:border-white/[0.12]",
              align === "right" && "right-0",
              align === "left" && "left-0",
              align === "center" && "left-1/2 -translate-x-1/2",
            )}
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

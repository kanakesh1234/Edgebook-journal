"use client";

import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatDateMedium } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import type { StreakFreezeSummary } from "@/lib/streak-freeze";
import { cn } from "@/lib/utils";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

export function SnowflakeIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M12 2v20" />
      <path d="M4.93 7.5 19.07 16.5" />
      <path d="M19.07 7.5 4.93 16.5" />
      <path d="m9.5 4.5 2.5 2.2 2.5-2.2" />
      <path d="m9.5 19.5 2.5-2.2 2.5 2.2" />
      <path d="m5.8 10.6 1.5-2.9-3.1-.5" />
      <path d="m18.2 13.4-1.5 2.9 3.1.5" />
      <path d="m18.2 10.6-1.5-2.9 3.1-.5" />
      <path d="m5.8 13.4 1.5 2.9-3.1.5" />
    </svg>
  );
}

export function FlameGlyph({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden
    >
      <path d="M12.74 2.45c.4 2.42-.68 4.46-2.19 6.08-1.1 1.18-1.88 2.44-1.88 4.02a3.33 3.33 0 0 0 6.66 0c0-.95-.35-1.82-.9-2.55 2.18.92 3.82 3.04 3.82 5.58a6.25 6.25 0 1 1-12.5 0c0-3.16 1.95-5.84 4.18-8.18 1.27-1.33 2.52-2.76 2.81-4.95Z" />
    </svg>
  );
}

/** Compact header pill showing current streak + icy Streak Freeze count. */
export function StreakFreezePill({
  summary,
  onClick,
}: {
  summary: StreakFreezeSummary;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.selection();
        onClick();
      }}
      aria-label={`Streak ${summary.streak} days · ${summary.stored} of ${summary.maxStored} monthly freezes stored`}
      title={`Streak Freeze · ${summary.stored} of ${summary.maxStored} stored`}
      className="group inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-surface/85 px-3 text-[12.5px] font-medium text-ink transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/45 hover:bg-raised active:scale-95"
    >
      <span className="inline-flex items-center gap-1">
        <FlameGlyph
          className={cn(
            "h-3.5 w-3.5 transition-transform duration-200 group-hover:scale-110",
            summary.streak > 0 ? "text-gold" : "text-muted",
          )}
        />
        <span className="num font-semibold text-ink">{summary.streak}</span>
      </span>

      <span className="h-3.5 w-px bg-line" aria-hidden />

      <span className="inline-flex items-center gap-1">
        <SnowflakeIcon
          className={cn(
            "h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-45",
            summary.stored > 0
              ? "text-sky-400 in-[[data-theme='light']]:text-sky-600"
              : "text-faint",
          )}
        />
        <span
          className={cn(
            "num text-[12px] font-semibold",
            summary.stored > 0
              ? "text-sky-400 in-[[data-theme='light']]:text-sky-600"
              : "text-faint",
          )}
        >
          {summary.stored}
        </span>
      </span>
    </button>
  );
}

/** Apple-style Streak Freeze modal with frost snowflake symbols in EdgeBook's UI. */
export function StreakFreezeModal({
  open,
  summary,
  onClose,
}: {
  open: boolean;
  summary: StreakFreezeSummary;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const headline =
    summary.stored === 0
      ? "Freeze vault empty."
      : summary.grantedThisMonth
        ? `${summary.monthName}'s freeze is in.`
        : `${summary.stored} of ${summary.maxStored} freezes ready.`;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="streak-freeze-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.2, ease: IOS_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-md in-[[data-theme='light']]:bg-black/30"
          role="dialog"
          aria-modal="true"
          aria-labelledby="streak-freeze-title"
        >
          <motion.div
            key="streak-freeze-card"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: reduce ? 0 : 0.24, ease: IOS_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] rounded-[24px] border border-line bg-overlay p-6 shadow-[var(--shadow-modal)]"
          >
            {/* Header badge */}
            <div className="flex items-center gap-3.5">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] border border-sky-400/25 bg-sky-400/[0.14] text-sky-400 shadow-[0_0_20px_-6px_rgba(56,189,248,0.45)] in-[[data-theme='light']]:border-sky-500/25 in-[[data-theme='light']]:bg-sky-500/[0.11] in-[[data-theme='light']]:text-sky-600">
                <SnowflakeIcon className="h-5 w-5" />
              </div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-400 in-[[data-theme='light']]:text-sky-600">
                Streak Freeze
              </p>
            </div>

            {/* Editorial title + concise rule */}
            <h2
              id="streak-freeze-title"
              className="mt-5 font-display text-[23px] font-semibold leading-tight tracking-[-0.025em] text-ink"
            >
              {headline}
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              One a month, up to 3 stored. A freeze covers a weekday you miss.
            </p>

            {/* Active protection note when a freeze saved the streak */}
            {summary.lastFrozenDate && (
              <div className="mt-3.5 inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-sky-400/[0.08] px-3 py-1 text-[12px] font-medium text-sky-300 in-[[data-theme='light']]:border-sky-500/25 in-[[data-theme='light']]:bg-sky-500/[0.08] in-[[data-theme='light']]:text-sky-700">
                <SnowflakeIcon className="h-3 w-3 shrink-0" />
                <span>
                  Covered {formatDateMedium(summary.lastFrozenDate)} ·{" "}
                  <span className="num font-semibold">{summary.streak}d</span> streak intact
                </span>
              </div>
            )}

            {/* Inset Monthly Freeze Slots Card */}
            <div className="mt-5 flex items-center justify-between gap-4 rounded-[16px] border border-line-soft bg-well/70 px-4 py-3.5 in-[[data-theme='light']]:bg-black/[0.025]">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-faint">
                  Monthly Freeze
                </p>
                <p className="num mt-0.5 text-[15px] font-semibold text-ink">
                  {summary.stored} of {summary.maxStored} stored
                </p>
              </div>

              <div className="flex items-center gap-2" aria-label={`${summary.stored} of ${summary.maxStored} freeze slots filled`}>
                {Array.from({ length: summary.maxStored }, (_, idx) => {
                  const filled = idx < summary.stored;
                  return (
                    <span
                      key={idx}
                      className={cn(
                        "grid h-10 w-10 place-items-center rounded-[11px] border transition-colors",
                        filled
                          ? "border-sky-400/40 bg-sky-400/[0.15] text-sky-400 shadow-[0_0_16px_-4px_rgba(56,189,248,0.38)] in-[[data-theme='light']]:border-sky-500/35 in-[[data-theme='light']]:bg-sky-500/[0.11] in-[[data-theme='light']]:text-sky-600"
                          : "border-line bg-surface/50 text-transparent",
                      )}
                    >
                      {filled ? <SnowflakeIcon className="h-4.5 w-4.5" /> : null}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Footer Close Button */}
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                onClose();
              }}
              className="mt-5 h-11 w-full rounded-[14px] border border-line bg-raised text-[14px] font-semibold text-ink transition-all duration-150 hover:border-gold/45 hover:bg-surface active:scale-[0.99]"
            >
              Close
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { SPRING_CHECK } from "@/components/ui/apple";
import { usePaletteOverride } from "./usePaletteOverride";
import "./tokens.css";

export function LrActionButton({
  children,
  disabled,
  loading,
  success,
  shortcut = true,
  onClick,
  onDisabledClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  success?: boolean;
  shortcut?: boolean;
  onClick: () => void;
  onDisabledClick?: () => void;
}) {
  const { palette, grayscale } = usePaletteOverride();
  const reduce = useReducedMotion();
  const inactive = Boolean(disabled || loading);

  return (
    <span
      className="lr-scope inline-flex"
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      <button
        type="button"
        aria-disabled={inactive || undefined}
        onClick={() => {
          if (loading) return;
          if (disabled) {
            onDisabledClick?.();
            return;
          }
          onClick();
        }}
        className="lr-cta inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold tracking-[-0.01em] transition-all duration-150 active:scale-[0.98]"
        data-inactive={inactive ? "true" : undefined}
        data-success={success ? "true" : undefined}
      >
        <AnimatePresence mode="wait" initial={false}>
          {loading ? (
            <motion.span
              key="loading"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.12 }}
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
              aria-hidden
            />
          ) : success ? (
            <motion.svg
              key="check"
              viewBox="0 0 16 16"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
              animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
              transition={reduce ? { duration: 0.1 } : SPRING_CHECK}
              aria-hidden
            >
              <motion.path
                d="M3.5 8.5 6.5 11.5 12.5 4.5"
                initial={reduce ? undefined : { pathLength: 0 }}
                animate={reduce ? undefined : { pathLength: 1 }}
                transition={reduce ? undefined : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              />
            </motion.svg>
          ) : null}
        </AnimatePresence>
        <span>{success ? "Saved" : children}</span>
        {shortcut && !loading && !success && (
          <kbd className="hidden rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10.5px] font-medium opacity-75 sm:inline">
            ⌘↵
          </kbd>
        )}
      </button>
    </span>
  );
}

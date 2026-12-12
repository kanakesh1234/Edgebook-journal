"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { APPLE_FONT_STYLE } from "./tokens";

export interface InsetGroupProps {
  title?: string;
  badge?: ReactNode;
  children: ReactNode;
  index?: number;
  className?: string;
}

/**
 * iOS Settings-style Inset Grouped List container with hairline dividers & staggered row entry.
 */
export function InsetGroup({
  title,
  badge,
  children,
  index = 0,
  className,
}: InsetGroupProps) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={
        reduce
          ? { duration: 0.12 }
          : { duration: 0.22, delay: index * 0.03, ease: [0.22, 1, 0.36, 1] }
      }
      className={cn("space-y-1.5", className)}
      style={APPLE_FONT_STYLE}
    >
      {(title || badge) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          {title && <p className="text-[13px] font-medium text-muted">{title}</p>}
          {badge}
        </div>
      )}
      <div className="divide-y divide-line-soft/75 overflow-hidden rounded-[16px] border border-line/75 bg-surface/80 dark:border-white/[0.07] dark:bg-white/[0.028]">
        {children}
      </div>
    </motion.div>
  );
}

export interface InsetRowProps {
  label?: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}

/**
 * 44px minimum-height row inside InsetGroup with clean left label & right-aligned/flex control.
 */
export function InsetRow({
  label,
  subtitle,
  leading,
  children,
  className,
  htmlFor,
}: InsetRowProps) {
  return (
    <div
      className={cn(
        "flex min-h-[44px] items-center justify-between gap-3 px-3.5 py-2 transition-colors focus-within:bg-ink/[0.02] dark:focus-within:bg-white/[0.025]",
        className,
      )}
    >
      {(leading || label || subtitle) && (
        <div className="flex min-w-0 shrink-0 items-center gap-2.5">
          {leading}
          <div className="min-w-0">
            {label && (
              htmlFor ? (
                <label
                  htmlFor={htmlFor}
                  className="block truncate text-[13.5px] font-medium text-ink"
                >
                  {label}
                </label>
              ) : (
                <span className="block truncate text-[13.5px] font-medium text-ink">
                  {label}
                </span>
              )
            )}
            {subtitle && (
              <span className="block truncate text-[11.5px] text-muted">{subtitle}</span>
            )}
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</div>
    </div>
  );
}

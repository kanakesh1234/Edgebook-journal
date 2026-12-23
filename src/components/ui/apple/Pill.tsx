"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  selected?: boolean;
  tone?: "default" | "gold" | "profit" | "loss";
  size?: "xs" | "sm";
}

const TONE_SELECTED: Record<NonNullable<PillProps["tone"]>, string> = {
  default:
    "border-line-strong bg-raised text-ink shadow-[inset_0_1px_0_var(--edge-top)] dark:border-white/[0.16] dark:bg-white/[0.1]",
  gold: "border-gold/45 bg-gold/[0.14] text-gold-deep dark:border-gold/40 dark:bg-gold/[0.16] dark:text-gold",
  profit:
    "border-profit/40 bg-profit/[0.13] text-profit-deep dark:border-profit/40 dark:bg-profit/[0.15] dark:text-profit",
  loss: "border-loss/40 bg-loss/[0.13] text-loss-deep dark:border-loss/40 dark:bg-loss/[0.15] dark:text-loss",
};

export function Pill({
  children,
  selected = false,
  tone = "default",
  size = "sm",
  className,
  type = "button",
  ...rest
}: PillProps) {
  return (
    <button
      type={type}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "inline-flex select-none items-center gap-1.5 rounded-full border font-medium transition-colors duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/55",
        size === "xs" ? "min-h-7 px-2.5 text-[12px]" : "min-h-8 px-3 text-[13px]",
        selected
          ? TONE_SELECTED[tone]
          : "border-line/80 bg-ink/[0.03] text-muted hover:border-line-strong hover:text-ink dark:border-white/[0.08] dark:bg-white/[0.03]",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

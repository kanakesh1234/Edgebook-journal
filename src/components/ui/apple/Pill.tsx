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
    "border-line-strong bg-raised text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] dark:border-white/[0.16] dark:bg-white/[0.1]",
  gold: "border-gold/45 bg-gold/[0.14] text-gold-deep dark:border-gold/40 dark:bg-gold/[0.16] dark:text-gold",
  profit:
    "border-[#30D158]/35 bg-[#30D158]/[0.12] text-[#15803D] dark:border-[#30D158]/35 dark:bg-[#30D158]/[0.14] dark:text-[#4CD964]",
  loss: "border-[#FF453A]/35 bg-[#FF453A]/[0.12] text-[#B91C1C] dark:border-[#FF453A]/35 dark:bg-[#FF453A]/[0.14] dark:text-[#FF6961]",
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

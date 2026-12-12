"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { APPLE_FONT_STYLE } from "./tokens";

export interface PillProps {
  children: ReactNode;
  tone?: "neutral" | "gold" | "profit" | "loss";
  tabular?: boolean;
  className?: string;
}

const TONE_CLS: Record<NonNullable<PillProps["tone"]>, string> = {
  neutral:
    "border-line/80 bg-ink/[0.045] text-muted dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-white/75",
  gold:
    "border-gold/35 bg-gold/[0.13] text-gold-deep dark:border-gold/35 dark:bg-gold/[0.15] dark:text-gold",
  profit:
    "border-[#30D158]/32 bg-[#30D158]/[0.12] text-[#1E7F3A] dark:border-[#30D158]/32 dark:bg-[#30D158]/[0.14] dark:text-[#5CE17D]",
  loss:
    "border-[#FF453A]/32 bg-[#FF453A]/[0.12] text-[#B91C1C] dark:border-[#FF453A]/32 dark:bg-[#FF453A]/[0.14] dark:text-[#FF746B]",
};

export function Pill({
  children,
  tone = "neutral",
  tabular = false,
  className,
}: PillProps) {
  return (
    <span
      style={APPLE_FONT_STYLE}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium",
        tabular && "tabular-nums",
        TONE_CLS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

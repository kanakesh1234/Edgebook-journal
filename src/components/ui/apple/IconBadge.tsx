"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { GLASS_HUES, type GlassHueId } from "./tokens";

export interface IconBadgeProps {
  children: ReactNode;
  hue?: GlassHueId;
  active?: boolean;
  size?: "sm" | "md";
  className?: string;
}

const SIZE_CLS: Record<NonNullable<IconBadgeProps["size"]>, string> = {
  sm: "h-8 w-8 rounded-[10px]",
  md: "h-9 w-9 rounded-[11px]",
};

/** Tinted squircle icon badge matching Daily Bias tiles. */
export function IconBadge({
  children,
  hue = "gold",
  active = false,
  size = "md",
  className,
}: IconBadgeProps) {
  const token = GLASS_HUES[hue];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center border transition-colors duration-150",
        SIZE_CLS[size],
        active ? token.tileActive : token.tile,
        className,
      )}
      aria-hidden
    >
      {children}
    </span>
  );
}

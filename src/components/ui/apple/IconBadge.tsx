"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { GLASS_HUES, type GlassHueId } from "./tokens";

export interface IconBadgeProps {
  children: ReactNode;
  hue?: GlassHueId;
  active?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/**
 * Tinted Apple squircle icon badge with 1px inner top specular highlight.
 */
export function IconBadge({
  children,
  hue = "gold",
  active = false,
  size = "md",
  className,
}: IconBadgeProps) {
  const token = GLASS_HUES[hue];
  const sizeCls =
    size === "sm"
      ? "h-7 w-7 rounded-[9px]"
      : size === "lg"
        ? "h-9 w-9 rounded-[11px]"
        : "h-8 w-8 rounded-[10px]";

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center border transition-all duration-200",
        sizeCls,
        active ? token.tileActive : token.tile,
        className,
      )}
    >
      {children}
    </span>
  );
}

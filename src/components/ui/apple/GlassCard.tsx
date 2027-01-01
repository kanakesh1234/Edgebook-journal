"use client";

import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { GLASS_HUES, WEBKIT_BLUR_MD, type GlassHueId } from "./tokens";

export interface GlassCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Apply GLASS_HUES filled/glow styling when active. */
  hue?: GlassHueId;
  active?: boolean;
  /** Enable Safari-safe backdrop-filter blur. */
  blur?: boolean;
  padding?: "none" | "sm" | "md" | "lg";
}

const PADDING: Record<NonNullable<GlassCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3.5",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
};

/**
 * Apple-style 19px-radius glass surface with specular top edge.
 * Uses Edgebook's warm obsidian / light canvas tokens so every step feels like one app.
 */
export function GlassCard({
  children,
  className,
  style,
  hue,
  active = false,
  blur = false,
  padding = "md",
}: GlassCardProps) {
  const hueToken = hue ? GLASS_HUES[hue] : null;
  const baseStyle: CSSProperties | undefined = blur ? { ...WEBKIT_BLUR_MD, ...style } : style;

  return (
    <div
      style={baseStyle}
      className={cn(
        "relative rounded-[19px] border transition-colors duration-150",
        "shadow-[0_10px_28px_-16px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.65)]",
        "dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)]",
        active && hueToken
          ? hueToken.cardFilled
          : "border-line/80 bg-surface/90 dark:border-white/[0.08] dark:bg-white/[0.032]",
        PADDING[padding],
        className,
      )}
    >
      {children}
    </div>
  );
}

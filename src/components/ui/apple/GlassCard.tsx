"use client";

import type { CSSProperties, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { APPLE_FONT_STYLE, SPRING_PANEL, WEBKIT_BLUR_MD, WEBKIT_BLUR_XL } from "./tokens";

export interface GlassCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  blur?: "none" | "md" | "xl";
  elevated?: boolean;
  /** Optional subtle entrance animation index (30ms stagger). */
  staggerIndex?: number;
  id?: string;
}

/**
 * Apple Liquid Glass surface card:
 * 19px radius, hairline border, specular top edge, Safari -webkit-backdrop-filter.
 */
export function GlassCard({
  children,
  className,
  style,
  blur = "md",
  elevated = false,
  staggerIndex,
  id,
}: GlassCardProps) {
  const reduce = useReducedMotion();
  const blurStyle = blur === "xl" ? WEBKIT_BLUR_XL : blur === "md" ? WEBKIT_BLUR_MD : undefined;

  const baseClass = cn(
    "relative rounded-[19px] border transition-colors duration-200",
    elevated
      ? "border-line/85 bg-raised/94 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.14)] dark:border-white/[0.11] dark:bg-[#17171f]/95 dark:shadow-[0_18px_44px_-18px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.09)]"
      : "border-line/80 bg-surface/88 shadow-[0_10px_28px_-16px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.12)] dark:border-white/[0.085] dark:bg-white/[0.035] dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.075)]",
    className,
  );

  const mergedStyle: CSSProperties = {
    ...APPLE_FONT_STYLE,
    ...blurStyle,
    ...style,
  };

  if (staggerIndex !== undefined) {
    return (
      <motion.div
        id={id}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={
          reduce
            ? { duration: 0.12 }
            : { ...SPRING_PANEL, delay: staggerIndex * 0.03 }
        }
        className={baseClass}
        style={mergedStyle}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <div id={id} className={baseClass} style={mergedStyle}>
      {children}
    </div>
  );
}

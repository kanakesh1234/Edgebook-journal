"use client";

import type { CSSProperties } from "react";
import type { Transition } from "motion/react";

export {
  GLASS_HUES,
  CONCEPT_CARD_HUES,
  FIELD_HUES,
  getConceptHue,
  type GlassHueId,
  type GlassHueToken,
} from "@/components/journal/liquid-glass-tokens";

export const APPLE_FONT_STYLE: CSSProperties = {
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter Variable", Inter, sans-serif',
};

export const TABULAR_NUMS_CLASS = "tabular-nums tracking-[-0.02em]";

export const TABULAR_NUMS_STYLE: CSSProperties = {
  fontVariantNumeric: "tabular-nums",
};

/** Safari-safe glass blur styles (explicit -webkit-backdrop-filter alongside backdrop-filter). */
export const WEBKIT_BLUR_MD: CSSProperties = {
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
};

export const WEBKIT_BLUR_XL: CSSProperties = {
  backdropFilter: "blur(24px)",
  WebkitBackdropFilter: "blur(24px)",
};

export const SPRING_SEGMENT = {
  type: "spring" as const,
  stiffness: 400,
  damping: 30,
};

export const SPRING_PANEL = {
  type: "spring" as const,
  stiffness: 360,
  damping: 32,
  mass: 0.9,
};

export const SPRING_SHEET = {
  type: "spring" as const,
  stiffness: 380,
  damping: 34,
  mass: 0.85,
};

export const SPRING_PRESS = {
  type: "spring" as const,
  stiffness: 480,
  damping: 32,
  mass: 0.7,
};

export const SPRING_CHECK = {
  type: "spring" as const,
  stiffness: 520,
  damping: 22,
};

export function motionTransition(
  reduceMotion: boolean | null,
  spring: Transition,
  reducedDuration = 0.12,
): Transition {
  return reduceMotion ? { duration: reducedDuration } : spring;
}

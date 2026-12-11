"use client";

import type { CSSProperties, ReactNode } from "react";
import type { DailyBiasAccentId, DailyBiasIconId } from "@/lib/daily-bias";
import { cn } from "@/lib/utils";
export { GLASS_HUES, CONCEPT_CARD_HUES, FIELD_HUES, getConceptHue, type GlassHueId, type GlassHueToken } from "./liquid-glass-tokens";

export const DAILY_BIAS_FONT_STYLE: CSSProperties = {
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter Variable", Inter, sans-serif',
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

export interface AccentSpec {
  id: DailyBiasAccentId;
  label: string;
  swatch: string;
  iconBg: string;
  iconText: string;
  chipSelected: string;
  dot: string;
}

export const DAILY_BIAS_ACCENTS: Record<DailyBiasAccentId, AccentSpec> = {
  gold: {
    id: "gold",
    label: "Gold",
    swatch: "bg-[#D8B36A]",
    iconBg: "bg-[#D8B36A]/[0.15] dark:bg-[#D8B36A]/[0.16]",
    iconText: "text-[#8F6B24] dark:text-[#E5C582]",
    chipSelected:
      "border-[#D8B36A]/55 bg-[#D8B36A]/[0.16] text-[#8F6B24] dark:border-[#D8B36A]/48 dark:bg-[#D8B36A]/[0.18] dark:text-[#F0D18D]",
    dot: "bg-[#D8B36A]",
  },
  emerald: {
    id: "emerald",
    label: "Green",
    swatch: "bg-[#30D158]",
    iconBg: "bg-[#30D158]/[0.14] dark:bg-[#30D158]/[0.15]",
    iconText: "text-[#1E7F3A] dark:text-[#30D158]",
    chipSelected:
      "border-[#30D158]/50 bg-[#30D158]/[0.14] text-[#1E7F3A] dark:border-[#30D158]/48 dark:bg-[#30D158]/[0.18] dark:text-[#5CE17D]",
    dot: "bg-[#30D158]",
  },
  rose: {
    id: "rose",
    label: "Red",
    swatch: "bg-[#FF453A]",
    iconBg: "bg-[#FF453A]/[0.14] dark:bg-[#FF453A]/[0.15]",
    iconText: "text-[#B91C1C] dark:text-[#FF453A]",
    chipSelected:
      "border-[#FF453A]/50 bg-[#FF453A]/[0.14] text-[#B91C1C] dark:border-[#FF453A]/48 dark:bg-[#FF453A]/[0.18] dark:text-[#FF746B]",
    dot: "bg-[#FF453A]",
  },
  amber: {
    id: "amber",
    label: "Orange",
    swatch: "bg-[#FF9F0A]",
    iconBg: "bg-[#FF9F0A]/[0.15] dark:bg-[#FF9F0A]/[0.15]",
    iconText: "text-[#B45309] dark:text-[#FF9F0A]",
    chipSelected:
      "border-[#FF9F0A]/50 bg-[#FF9F0A]/[0.15] text-[#B45309] dark:border-[#FF9F0A]/48 dark:bg-[#FF9F0A]/[0.18] dark:text-[#FFB840]",
    dot: "bg-[#FF9F0A]",
  },
  sky: {
    id: "sky",
    label: "Blue",
    swatch: "bg-[#0A84FF]",
    iconBg: "bg-[#0A84FF]/[0.14] dark:bg-[#0A84FF]/[0.15]",
    iconText: "text-[#0066CC] dark:text-[#0A84FF]",
    chipSelected:
      "border-[#0A84FF]/50 bg-[#0A84FF]/[0.14] text-[#0066CC] dark:border-[#0A84FF]/48 dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]",
    dot: "bg-[#0A84FF]",
  },
  violet: {
    id: "violet",
    label: "Purple",
    swatch: "bg-[#BF5AF2]",
    iconBg: "bg-[#BF5AF2]/[0.14] dark:bg-[#BF5AF2]/[0.15]",
    iconText: "text-[#8E35BD] dark:text-[#BF5AF2]",
    chipSelected:
      "border-[#BF5AF2]/50 bg-[#BF5AF2]/[0.14] text-[#8E35BD] dark:border-[#BF5AF2]/48 dark:bg-[#BF5AF2]/[0.18] dark:text-[#DA8FFF]",
    dot: "bg-[#BF5AF2]",
  },
  slate: {
    id: "slate",
    label: "Gray",
    swatch: "bg-[#8E8E93]",
    iconBg: "bg-ink/[0.07] dark:bg-white/[0.08]",
    iconText: "text-muted dark:text-[#C7C7CC]",
    chipSelected:
      "border-line-strong bg-ink/[0.08] text-ink dark:border-white/[0.2] dark:bg-white/[0.12]",
    dot: "bg-[#8E8E93]",
  },
};

export const DAILY_BIAS_ACCENT_LIST: AccentSpec[] = Object.values(DAILY_BIAS_ACCENTS);

export const DAILY_BIAS_ICON_LIST: { id: DailyBiasIconId; label: string }[] = [
  { id: "trend", label: "Trend" },
  { id: "wave", label: "Wave" },
  { id: "layers", label: "Layers" },
  { id: "crosshair", label: "Entry" },
  { id: "droplet", label: "Liquidity" },
  { id: "blocks", label: "Blocks" },
  { id: "bolt", label: "Impulse" },
  { id: "compass", label: "Structure" },
  { id: "clock", label: "Session" },
  { id: "spark", label: "Catalyst" },
  { id: "mind", label: "State" },
  { id: "target", label: "Target" },
];

export function DailyBiasIcon({
  id,
  className,
}: {
  id?: DailyBiasIconId;
  className?: string;
}): ReactNode {
  const cls = cn("h-[17px] w-[17px]", className);
  switch (id) {
    case "trend":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3.5 14.5 8.5 9.5l3 3 5-6" />
          <path d="M12.5 6.5h4v4" />
        </svg>
      );
    case "wave":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 11.5c2.2-5 3.8-5 5.4 0s3.2 5 5.4 0 2.7-3.8 4.2-1.2" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M10 3.5 3 7.3 10 11l7-3.7-7-3.8Z" />
          <path d="M3 11.4 10 15.2l7-3.8" />
        </svg>
      );
    case "crosshair":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
          <circle cx="10" cy="10" r="5.5" />
          <path d="M10 2.5v2.3M10 15.2v2.3M2.5 10h2.3M15.2 10h2.3" />
        </svg>
      );
    case "droplet":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M10 2.8c3 3.9 5 6.5 5 9a5 5 0 1 1-10 0c0-2.5 2-5.1 5-9Z" />
        </svg>
      );
    case "blocks":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="3.8" width="14" height="4" rx="1.4" />
          <rect x="3" y="12.2" width="14" height="4" rx="1.4" />
          <path d="M5.5 10h9" strokeDasharray="2 2.2" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M11 2.8 4.8 11h4.7L9 17.2 15.2 9h-4.7L11 2.8Z" />
        </svg>
      );
    case "compass":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="10" cy="10" r="6.8" />
          <path d="m12.8 7.2-1.7 4.5-4.5 1.7 1.7-4.5 4.5-1.7Z" />
        </svg>
      );
    case "clock":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="10" cy="10" r="6.8" />
          <path d="M10 6.2V10l2.6 1.8" />
        </svg>
      );
    case "mind":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="10" cy="10" r="6.8" />
          <path d="M6 10.2h1.9l1.2-2.5 1.7 4.6 1.2-2.1H14" />
        </svg>
      );
    case "target":
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
          <circle cx="10" cy="10" r="6.8" />
          <circle cx="10" cy="10" r="3.4" />
          <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "spark":
    default:
      return (
        <svg viewBox="0 0 20 20" className={cls} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M10 2.8 11.7 8.3 17.2 10 11.7 11.7 10 17.2 8.3 11.7 2.8 10 8.3 8.3 10 2.8Z" />
        </svg>
      );
  }
}

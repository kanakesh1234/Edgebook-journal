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
    swatch: "bg-gold",
    iconBg: "bg-gold/[0.14]",
    iconText: "text-gold-deep dark:text-gold",
    chipSelected:
      "border-gold/55 bg-gold/[0.15] text-gold-deep dark:border-gold/45 dark:bg-gold/[0.16] dark:text-gold",
    dot: "bg-gold-strong",
  },
  emerald: {
    id: "emerald",
    label: "Green",
    swatch: "bg-profit",
    iconBg: "bg-profit/[0.14]",
    iconText: "text-profit",
    chipSelected:
      "border-profit/45 bg-profit/[0.14] text-profit",
    dot: "bg-profit",
  },
  rose: {
    id: "rose",
    label: "Red",
    swatch: "bg-loss",
    iconBg: "bg-loss/[0.14]",
    iconText: "text-loss",
    chipSelected:
      "border-loss/45 bg-loss/[0.14] text-loss",
    dot: "bg-loss",
  },
  amber: {
    id: "amber",
    label: "Amber",
    swatch: "bg-amber-400",
    iconBg: "bg-amber-500/[0.15]",
    iconText: "text-amber-600 dark:text-amber-400",
    chipSelected:
      "border-amber-500/45 bg-amber-500/[0.15] text-amber-600 dark:border-amber-400/45 dark:bg-amber-400/[0.16] dark:text-amber-300",
    dot: "bg-amber-400",
  },
  sky: {
    id: "sky",
    label: "Sky",
    swatch: "bg-sky-400",
    iconBg: "bg-sky-500/[0.15]",
    iconText: "text-sky-600 dark:text-sky-400",
    chipSelected:
      "border-sky-500/45 bg-sky-500/[0.15] text-sky-600 dark:border-sky-400/45 dark:bg-sky-400/[0.16] dark:text-sky-300",
    dot: "bg-sky-400",
  },
  violet: {
    id: "violet",
    label: "Violet",
    swatch: "bg-violet-400",
    iconBg: "bg-violet-500/[0.15]",
    iconText: "text-violet-600 dark:text-violet-400",
    chipSelected:
      "border-violet-500/45 bg-violet-500/[0.15] text-violet-600 dark:border-violet-400/45 dark:bg-violet-400/[0.16] dark:text-violet-300",
    dot: "bg-violet-400",
  },
  slate: {
    id: "slate",
    label: "Slate",
    swatch: "bg-slate-400",
    iconBg: "bg-slate-500/[0.14]",
    iconText: "text-slate-600 dark:text-slate-300",
    chipSelected:
      "border-slate-500/40 bg-slate-500/[0.14] text-slate-700 dark:border-slate-400/40 dark:bg-slate-400/[0.16] dark:text-slate-200",
    dot: "bg-slate-400",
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

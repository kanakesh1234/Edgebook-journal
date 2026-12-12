import type { DailyBiasAccentId } from "@/lib/daily-bias";

/**
 * Apple dark-mode system hue palette (visionOS / iOS 26 / macOS Tahoe Liquid Glass).
 * Each hue provides:
 * - 12–16% tinted fill (tile resting state) + brighter 20–24% fill (filled/active state)
 * - 24–32% tinted border
 * - Full-strength icon color (>= 3:1 contrast) & readable text (>= 4.5:1 contrast)
 * - Soft colored glow & focus ring in the item's hue
 */
export type GlassHueId =
  | "blue"
  | "indigo"
  | "purple"
  | "teal"
  | "mint"
  | "green"
  | "yellow"
  | "orange"
  | "red"
  | "pink"
  | "gold"
  | "gray";

export interface GlassHueToken {
  id: GlassHueId;
  hex: string;
  /** 36px squircle tile at rest: 12–16% fill, 24–32% border, 1px inner top highlight, full-color glyph */
  tile: string;
  /** Brighter tile when card/field is filled or active */
  tileActive: string;
  /** Filled card border + subtle tinted wash + soft colored glow */
  cardFilled: string;
  /** Card focus-within ring + glow in the item's hue */
  focusWithin: string;
  /** Full-strength icon color */
  iconText: string;
  /** High-contrast accent text for summaries and values */
  accentText: string;
  /** Tinted badge/chip for Autopsy, Journal, Analytics */
  badge: string;
  /** Small filled check badge */
  checkBadge: string;
  /** Subtle swatch dot */
  dot: string;
}

export const GLASS_HUES: Record<GlassHueId, GlassHueToken> = {
  blue: {
    id: "blue",
    hex: "#0A84FF",
    tile: "border-[#0A84FF]/30 bg-[#0A84FF]/[0.15] text-[#0A84FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#0A84FF]/45 bg-[#0A84FF]/[0.24] text-[#409CFF] shadow-[0_0_14px_-4px_rgba(10,132,255,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#0A84FF]/35 bg-[#0A84FF]/[0.075] shadow-[0_8px_22px_-12px_rgba(10,132,255,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#0A84FF]/55",
    focusWithin: "focus-within:border-[#0A84FF]/55 focus-within:ring-2 focus-within:ring-[#0A84FF]/22 focus-within:shadow-[0_0_24px_-10px_rgba(10,132,255,0.45)]",
    iconText: "text-[#0A84FF]",
    accentText: "text-[#0066CC] dark:text-[#5AC8FA]",
    badge: "border-[#0A84FF]/30 bg-[#0A84FF]/[0.14] text-[#0066CC] dark:text-[#64B5FF]",
    checkBadge: "bg-[#0A84FF]/22 text-[#409CFF]",
    dot: "bg-[#0A84FF]",
  },
  indigo: {
    id: "indigo",
    hex: "#5E5CE6",
    tile: "border-[#5E5CE6]/30 bg-[#5E5CE6]/[0.15] text-[#7D7AFF] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#5E5CE6]/48 bg-[#5E5CE6]/[0.25] text-[#8E8CFF] shadow-[0_0_14px_-4px_rgba(94,92,230,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#5E5CE6]/38 bg-[#5E5CE6]/[0.08] shadow-[0_8px_22px_-12px_rgba(94,92,230,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#5E5CE6]/55",
    focusWithin: "focus-within:border-[#5E5CE6]/55 focus-within:ring-2 focus-within:ring-[#5E5CE6]/22 focus-within:shadow-[0_0_24px_-10px_rgba(94,92,230,0.45)]",
    iconText: "text-[#7D7AFF]",
    accentText: "text-[#4B48C9] dark:text-[#9A98FF]",
    badge: "border-[#5E5CE6]/32 bg-[#5E5CE6]/[0.15] text-[#4B48C9] dark:text-[#A09EFF]",
    checkBadge: "bg-[#5E5CE6]/24 text-[#9A98FF]",
    dot: "bg-[#5E5CE6]",
  },
  purple: {
    id: "purple",
    hex: "#BF5AF2",
    tile: "border-[#BF5AF2]/30 bg-[#BF5AF2]/[0.15] text-[#BF5AF2] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#BF5AF2]/48 bg-[#BF5AF2]/[0.25] text-[#DA8FFF] shadow-[0_0_14px_-4px_rgba(191,90,242,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#BF5AF2]/36 bg-[#BF5AF2]/[0.075] shadow-[0_8px_22px_-12px_rgba(191,90,242,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#BF5AF2]/55",
    focusWithin: "focus-within:border-[#BF5AF2]/55 focus-within:ring-2 focus-within:ring-[#BF5AF2]/22 focus-within:shadow-[0_0_24px_-10px_rgba(191,90,242,0.45)]",
    iconText: "text-[#BF5AF2]",
    accentText: "text-[#8E35BD] dark:text-[#DA8FFF]",
    badge: "border-[#BF5AF2]/32 bg-[#BF5AF2]/[0.14] text-[#8E35BD] dark:text-[#DA8FFF]",
    checkBadge: "bg-[#BF5AF2]/22 text-[#DA8FFF]",
    dot: "bg-[#BF5AF2]",
  },
  teal: {
    id: "teal",
    hex: "#64D2FF",
    tile: "border-[#64D2FF]/28 bg-[#64D2FF]/[0.14] text-[#64D2FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#64D2FF]/45 bg-[#64D2FF]/[0.23] text-[#8CE0FF] shadow-[0_0_14px_-4px_rgba(100,210,255,0.52),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#64D2FF]/34 bg-[#64D2FF]/[0.07] shadow-[0_8px_22px_-12px_rgba(100,210,255,0.4),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#64D2FF]/52",
    focusWithin: "focus-within:border-[#64D2FF]/55 focus-within:ring-2 focus-within:ring-[#64D2FF]/22 focus-within:shadow-[0_0_24px_-10px_rgba(100,210,255,0.42)]",
    iconText: "text-[#64D2FF]",
    accentText: "text-[#0E7490] dark:text-[#7AD9FF]",
    badge: "border-[#64D2FF]/30 bg-[#64D2FF]/[0.14] text-[#0E7490] dark:text-[#7AD9FF]",
    checkBadge: "bg-[#64D2FF]/22 text-[#7AD9FF]",
    dot: "bg-[#64D2FF]",
  },
  mint: {
    id: "mint",
    hex: "#63E6BE",
    tile: "border-[#63E6BE]/28 bg-[#63E6BE]/[0.14] text-[#63E6BE] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#63E6BE]/45 bg-[#63E6BE]/[0.23] text-[#8AF0D0] shadow-[0_0_14px_-4px_rgba(99,230,190,0.52),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#63E6BE]/34 bg-[#63E6BE]/[0.07] shadow-[0_8px_22px_-12px_rgba(99,230,190,0.4),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#63E6BE]/52",
    focusWithin: "focus-within:border-[#63E6BE]/55 focus-within:ring-2 focus-within:ring-[#63E6BE]/22 focus-within:shadow-[0_0_24px_-10px_rgba(99,230,190,0.42)]",
    iconText: "text-[#63E6BE]",
    accentText: "text-[#0F766E] dark:text-[#73ECC8]",
    badge: "border-[#63E6BE]/30 bg-[#63E6BE]/[0.14] text-[#0F766E] dark:text-[#73ECC8]",
    checkBadge: "bg-[#63E6BE]/22 text-[#73ECC8]",
    dot: "bg-[#63E6BE]",
  },
  green: {
    id: "green",
    hex: "#30D158",
    tile: "border-[#30D158]/30 bg-[#30D158]/[0.14] text-[#30D158] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#30D158]/48 bg-[#30D158]/[0.24] text-[#5CE17D] shadow-[0_0_14px_-4px_rgba(48,209,88,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#30D158]/36 bg-[#30D158]/[0.075] shadow-[0_8px_22px_-12px_rgba(48,209,88,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#30D158]/55",
    focusWithin: "focus-within:border-[#30D158]/55 focus-within:ring-2 focus-within:ring-[#30D158]/22 focus-within:shadow-[0_0_24px_-10px_rgba(48,209,88,0.45)]",
    iconText: "text-[#30D158]",
    accentText: "text-[#1E7F3A] dark:text-[#5CE17D]",
    badge: "border-[#30D158]/32 bg-[#30D158]/[0.14] text-[#1E7F3A] dark:text-[#5CE17D]",
    checkBadge: "bg-[#30D158]/22 text-[#5CE17D]",
    dot: "bg-[#30D158]",
  },
  yellow: {
    id: "yellow",
    hex: "#FFD60A",
    tile: "border-[#FFD60A]/28 bg-[#FFD60A]/[0.14] text-[#FFD60A] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#FFD60A]/45 bg-[#FFD60A]/[0.23] text-[#FFE24D] shadow-[0_0_14px_-4px_rgba(255,214,10,0.5),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#FFD60A]/34 bg-[#FFD60A]/[0.07] shadow-[0_8px_22px_-12px_rgba(255,214,10,0.38),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#FFD60A]/52",
    focusWithin: "focus-within:border-[#FFD60A]/55 focus-within:ring-2 focus-within:ring-[#FFD60A]/22 focus-within:shadow-[0_0_24px_-10px_rgba(255,214,10,0.42)]",
    iconText: "text-[#FFD60A]",
    accentText: "text-[#9A7400] dark:text-[#FFE047]",
    badge: "border-[#FFD60A]/30 bg-[#FFD60A]/[0.14] text-[#9A7400] dark:text-[#FFE047]",
    checkBadge: "bg-[#FFD60A]/22 text-[#FFE047]",
    dot: "bg-[#FFD60A]",
  },
  orange: {
    id: "orange",
    hex: "#FF9F0A",
    tile: "border-[#FF9F0A]/30 bg-[#FF9F0A]/[0.15] text-[#FF9F0A] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#FF9F0A]/48 bg-[#FF9F0A]/[0.24] text-[#FFB840] shadow-[0_0_14px_-4px_rgba(255,159,10,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#FF9F0A]/36 bg-[#FF9F0A]/[0.075] shadow-[0_8px_22px_-12px_rgba(255,159,10,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#FF9F0A]/55",
    focusWithin: "focus-within:border-[#FF9F0A]/55 focus-within:ring-2 focus-within:ring-[#FF9F0A]/22 focus-within:shadow-[0_0_24px_-10px_rgba(255,159,10,0.45)]",
    iconText: "text-[#FF9F0A]",
    accentText: "text-[#B45309] dark:text-[#FFB840]",
    badge: "border-[#FF9F0A]/32 bg-[#FF9F0A]/[0.14] text-[#B45309] dark:text-[#FFB840]",
    checkBadge: "bg-[#FF9F0A]/22 text-[#FFB840]",
    dot: "bg-[#FF9F0A]",
  },
  red: {
    id: "red",
    hex: "#FF453A",
    tile: "border-[#FF453A]/30 bg-[#FF453A]/[0.15] text-[#FF453A] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#FF453A]/48 bg-[#FF453A]/[0.24] text-[#FF6961] shadow-[0_0_14px_-4px_rgba(255,69,58,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#FF453A]/36 bg-[#FF453A]/[0.075] shadow-[0_8px_22px_-12px_rgba(255,69,58,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#FF453A]/55",
    focusWithin: "focus-within:border-[#FF453A]/55 focus-within:ring-2 focus-within:ring-[#FF453A]/22 focus-within:shadow-[0_0_24px_-10px_rgba(255,69,58,0.45)]",
    iconText: "text-[#FF453A]",
    accentText: "text-[#B91C1C] dark:text-[#FF746B]",
    badge: "border-[#FF453A]/32 bg-[#FF453A]/[0.14] text-[#B91C1C] dark:text-[#FF746B]",
    checkBadge: "bg-[#FF453A]/22 text-[#FF746B]",
    dot: "bg-[#FF453A]",
  },
  pink: {
    id: "pink",
    hex: "#FF375F",
    tile: "border-[#FF375F]/30 bg-[#FF375F]/[0.15] text-[#FF375F] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#FF375F]/48 bg-[#FF375F]/[0.24] text-[#FF6482] shadow-[0_0_14px_-4px_rgba(255,55,95,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#FF375F]/36 bg-[#FF375F]/[0.075] shadow-[0_8px_22px_-12px_rgba(255,55,95,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#FF375F]/55",
    focusWithin: "focus-within:border-[#FF375F]/55 focus-within:ring-2 focus-within:ring-[#FF375F]/22 focus-within:shadow-[0_0_24px_-10px_rgba(255,55,95,0.45)]",
    iconText: "text-[#FF375F]",
    accentText: "text-[#BE123C] dark:text-[#FF6E8B]",
    badge: "border-[#FF375F]/32 bg-[#FF375F]/[0.14] text-[#BE123C] dark:text-[#FF6E8B]",
    checkBadge: "bg-[#FF375F]/22 text-[#FF6E8B]",
    dot: "bg-[#FF375F]",
  },
  gold: {
    id: "gold",
    hex: "#D8B36A",
    tile: "border-[#D8B36A]/32 bg-[#D8B36A]/[0.15] text-[#E5C582] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    tileActive: "border-[#D8B36A]/50 bg-[#D8B36A]/[0.24] text-[#F2D89B] shadow-[0_0_14px_-4px_rgba(216,179,106,0.55),inset_0_1px_0_rgba(255,255,255,0.28)]",
    cardFilled: "border-[#D8B36A]/38 bg-[#D8B36A]/[0.08] shadow-[0_8px_22px_-12px_rgba(216,179,106,0.42),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-[#D8B36A]/55",
    focusWithin: "focus-within:border-[#D8B36A]/55 focus-within:ring-2 focus-within:ring-[#D8B36A]/22 focus-within:shadow-[0_0_24px_-10px_rgba(216,179,106,0.45)]",
    iconText: "text-[#E5C582]",
    accentText: "text-[#8F6B24] dark:text-[#F0D18D]",
    badge: "border-[#D8B36A]/34 bg-[#D8B36A]/[0.14] text-[#8F6B24] dark:text-[#F0D18D]",
    checkBadge: "bg-[#D8B36A]/24 text-[#F0D18D]",
    dot: "bg-[#D8B36A]",
  },
  gray: {
    id: "gray",
    hex: "#8E8E93",
    tile: "border-white/[0.14] bg-white/[0.08] text-white/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]",
    tileActive: "border-white/[0.24] bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]",
    cardFilled: "border-white/[0.18] bg-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-white/[0.26]",
    focusWithin: "focus-within:border-white/30 focus-within:ring-2 focus-within:ring-white/12",
    iconText: "text-white/75",
    accentText: "text-muted dark:text-white/80",
    badge: "border-white/[0.14] bg-white/[0.07] text-muted dark:text-white/80",
    checkBadge: "bg-white/[0.14] text-white/85",
    dot: "bg-[#8E8E93]",
  },
};

/**
 * Canonical hue mapping for all 13 Daily Bias concept cards.
 * Shared consistently across Plan, Focus Mode, Summary, Autopsy, Analytics, and Journal.
 */
export const CONCEPT_CARD_HUES: Record<string, GlassHueId> = {
  htf_bias: "gold",
  market_phase: "teal",
  large_smt: "indigo",
  small_smt: "blue",
  liquidity: "green",
  pd_arrays: "orange",
  ny_manipulation: "pink",
  htf_timeframes: "blue",
  market_structure: "yellow",
  po3: "purple",
  session_context: "orange",
  first_pfvg: "mint",
  delivery: "red",
  execution_state: "gold",
};

const ACCENT_TO_HUE: Record<DailyBiasAccentId, GlassHueId> = {
  gold: "gold",
  emerald: "green",
  sky: "blue",
  violet: "purple",
  rose: "pink",
  amber: "orange",
  slate: "gray",
};

/**
 * Resolves the Apple system hue for a Daily Bias concept card.
 * Prefers the canonical 13-card map so each concept has a distinct, memorable hue,
 * falling back to the user's configured accentColor for custom categories.
 */
export function getConceptHue(categoryId?: string, accentColor?: DailyBiasAccentId): GlassHueToken {
  if (categoryId && CONCEPT_CARD_HUES[categoryId]) {
    return GLASS_HUES[CONCEPT_CARD_HUES[categoryId]!];
  }
  if (accentColor && ACCENT_TO_HUE[accentColor]) {
    return GLASS_HUES[ACCENT_TO_HUE[accentColor]];
  }
  return GLASS_HUES.gold;
}

/** Semantic field hues for Log Trade cards & collapsed disclosure rows */
export const FIELD_HUES = {
  entry: GLASS_HUES.blue,
  exit: GLASS_HUES.orange,
  stopLoss: GLASS_HUES.red,
  takeProfit: GLASS_HUES.green,
  mfe: GLASS_HUES.green,
  mae: GLASS_HUES.red,
  more: GLASS_HUES.gray,
  chart: GLASS_HUES.purple,
} as const;

/* ============================================================================
 * Apple HIG Design System Tokens (iOS 26 / macOS Tahoe, Liquid Glass)
 * Shared across Plan & Record (Log trade, Review) and extracted controls.
 * ============================================================================ */

export const HIG_FONT_FAMILY =
  '-apple-system, "SF Pro Display", "SF Pro Text", Inter, system-ui, sans-serif';

export const HIG_SPRING = {
  type: "spring" as const,
  stiffness: 300,
  damping: 30,
};

export const HIG_RADII = {
  modal: 28,
  group: 20,
  control: 10,
  tile: 7,
} as const;

/** Edgebook unified surfaces & hairlines (warm obsidian Dark / warm ivory Light) */
export const HIG_SURFACE = {
  /** Translucent modal material: blur(40px) saturate(180%), warm obsidian/ivory surface, 1px inner top highlight */
  modal:
    "rounded-[28px] bg-surface/94 dark:bg-surface/92 backdrop-blur-[40px] backdrop-saturate-[180%] " +
    "border border-line/80 shadow-[inset_0_1px_0_var(--edge-top),0_32px_90px_-18px_rgba(38,34,26,0.28)] " +
    "dark:border-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_36px_96px_-16px_rgba(0,0,0,0.82)]",
  /** Grouped inset container: concentric 20px radius, warm surface well */
  group:
    "rounded-[20px] border border-line/80 bg-surface/85 dark:border-white/[0.07] dark:bg-raised/70 overflow-hidden",
  /** 0.5px system hairline divider */
  hairline: "border-line dark:border-white/[0.08]",
  hairlineBg: "bg-line dark:bg-white/[0.08]",
  /** Neutral segmented control track (36px, 10px radius) */
  segmentTrack:
    "rounded-[10px] border border-line/75 bg-well p-[2px] dark:border-white/[0.08] dark:bg-canvas/80",
  /** Raised neutral segmented thumb */
  segmentThumb:
    "rounded-[8px] bg-raised shadow-[0_1px_3px_rgba(38,34,26,0.14),0_1px_1px_rgba(38,34,26,0.06)] dark:bg-overlay dark:shadow-[0_1px_4px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.1)]",
} as const;

/** iOS Settings-style solid system-colour tiles (28px, radius 7, white glyph) */
export type SettingsTileHue = "blue" | "orange" | "indigo" | "red" | "green" | "gray";

export const SETTINGS_TILE_BG: Record<SettingsTileHue, string> = {
  blue: "bg-[#0A84FF] text-white",
  orange: "bg-[#FF9F0A] text-white",
  indigo: "bg-[#5E5CE6] text-white",
  red: "bg-[#FF453A] text-white",
  green: "bg-[#30D158] text-white",
  gray: "bg-[#636366] text-white",
};

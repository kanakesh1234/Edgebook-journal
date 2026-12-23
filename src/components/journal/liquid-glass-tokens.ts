import type { DailyBiasAccentId } from "@/lib/daily-bias";

/**
 * Edgebook semantic token palette for Plan & Record cards and controls.
 * Strictly anchored to Edgebook's theme tokens (THEME.md):
 * - Neutral surfaces (`bg-surface`, `bg-raised`, `border-line`, `border-line-strong`)
 * - Single brand accent (`gold` / `gold-deep` / `gold-strong`)
 * - Semantic profit (`profit`) and loss (`loss`) only where directional/result meaning applies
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
  /** 36px squircle tile at rest */
  tile: string;
  /** Active/filled squircle tile */
  tileActive: string;
  /** Filled card border + subtle tinted wash */
  cardFilled: string;
  /** Card focus-within ring */
  focusWithin: string;
  /** Icon color */
  iconText: string;
  /** High-contrast accent text for summaries and values */
  accentText: string;
  /** Tinted badge/chip */
  badge: string;
  /** Small filled check badge */
  checkBadge: string;
  /** Subtle swatch dot */
  dot: string;
}

const BLUE_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#38bdf8",
  tile: "border-sky-500/25 bg-sky-500/[0.13] text-sky-600 dark:border-sky-400/25 dark:bg-sky-400/[0.14] dark:text-sky-400",
  tileActive: "border-sky-500/50 bg-sky-500/[0.22] text-sky-600 shadow-[0_0_12px_-3px_rgba(56,189,248,0.45)] dark:border-sky-400/55 dark:bg-sky-400/[0.24] dark:text-sky-300",
  cardFilled: "border-sky-500/40 bg-sky-500/[0.07] hover:border-sky-400/60 dark:border-sky-400/35 dark:bg-sky-400/[0.08]",
  focusWithin: "focus-within:border-sky-400/55 focus-within:ring-2 focus-within:ring-sky-400/15",
  iconText: "text-sky-600 dark:text-sky-400",
  accentText: "text-sky-600 dark:text-sky-400",
  badge: "border-sky-500/35 bg-sky-500/[0.14] text-sky-600 dark:border-sky-400/35 dark:bg-sky-400/[0.14] dark:text-sky-300",
  checkBadge: "bg-sky-500/[0.2] text-sky-600 dark:bg-sky-400/[0.22] dark:text-sky-300",
  dot: "bg-sky-400",
};

const INDIGO_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#818cf8",
  tile: "border-indigo-500/25 bg-indigo-500/[0.13] text-indigo-600 dark:border-indigo-400/25 dark:bg-indigo-400/[0.14] dark:text-indigo-400",
  tileActive: "border-indigo-500/50 bg-indigo-500/[0.22] text-indigo-600 shadow-[0_0_12px_-3px_rgba(129,140,248,0.45)] dark:border-indigo-400/55 dark:bg-indigo-400/[0.24] dark:text-indigo-300",
  cardFilled: "border-indigo-500/40 bg-indigo-500/[0.07] hover:border-indigo-400/60 dark:border-indigo-400/35 dark:bg-indigo-400/[0.08]",
  focusWithin: "focus-within:border-indigo-400/55 focus-within:ring-2 focus-within:ring-indigo-400/15",
  iconText: "text-indigo-600 dark:text-indigo-400",
  accentText: "text-indigo-600 dark:text-indigo-400",
  badge: "border-indigo-500/35 bg-indigo-500/[0.14] text-indigo-600 dark:border-indigo-400/35 dark:bg-indigo-400/[0.14] dark:text-indigo-300",
  checkBadge: "bg-indigo-500/[0.2] text-indigo-600 dark:bg-indigo-400/[0.22] dark:text-indigo-300",
  dot: "bg-indigo-400",
};

const PURPLE_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#a78bfa",
  tile: "border-violet-500/25 bg-violet-500/[0.13] text-violet-600 dark:border-violet-400/25 dark:bg-violet-400/[0.14] dark:text-violet-400",
  tileActive: "border-violet-500/50 bg-violet-500/[0.22] text-violet-600 shadow-[0_0_12px_-3px_rgba(167,139,250,0.45)] dark:border-violet-400/55 dark:bg-violet-400/[0.24] dark:text-violet-300",
  cardFilled: "border-violet-500/40 bg-violet-500/[0.07] hover:border-violet-400/60 dark:border-violet-400/35 dark:bg-violet-400/[0.08]",
  focusWithin: "focus-within:border-violet-400/55 focus-within:ring-2 focus-within:ring-violet-400/15",
  iconText: "text-violet-600 dark:text-violet-400",
  accentText: "text-violet-600 dark:text-violet-400",
  badge: "border-violet-500/35 bg-violet-500/[0.14] text-violet-600 dark:border-violet-400/35 dark:bg-violet-400/[0.14] dark:text-violet-300",
  checkBadge: "bg-violet-500/[0.2] text-violet-600 dark:bg-violet-400/[0.22] dark:text-violet-300",
  dot: "bg-violet-400",
};

const TEAL_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#2dd4bf",
  tile: "border-teal-500/25 bg-teal-500/[0.13] text-teal-600 dark:border-teal-400/25 dark:bg-teal-400/[0.14] dark:text-teal-400",
  tileActive: "border-teal-500/50 bg-teal-500/[0.22] text-teal-600 shadow-[0_0_12px_-3px_rgba(45,212,191,0.45)] dark:border-teal-400/55 dark:bg-teal-400/[0.24] dark:text-teal-300",
  cardFilled: "border-teal-500/40 bg-teal-500/[0.07] hover:border-teal-400/60 dark:border-teal-400/35 dark:bg-teal-400/[0.08]",
  focusWithin: "focus-within:border-teal-400/55 focus-within:ring-2 focus-within:ring-teal-400/15",
  iconText: "text-teal-600 dark:text-teal-400",
  accentText: "text-teal-600 dark:text-teal-400",
  badge: "border-teal-500/35 bg-teal-500/[0.14] text-teal-600 dark:border-teal-400/35 dark:bg-teal-400/[0.14] dark:text-teal-300",
  checkBadge: "bg-teal-500/[0.2] text-teal-600 dark:bg-teal-400/[0.22] dark:text-teal-300",
  dot: "bg-teal-400",
};

const MINT_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#34d399",
  tile: "border-emerald-500/25 bg-emerald-500/[0.13] text-emerald-600 dark:border-emerald-400/25 dark:bg-emerald-400/[0.14] dark:text-emerald-400",
  tileActive: "border-emerald-500/50 bg-emerald-500/[0.22] text-emerald-600 shadow-[0_0_12px_-3px_rgba(52,211,153,0.45)] dark:border-emerald-400/55 dark:bg-emerald-400/[0.24] dark:text-emerald-300",
  cardFilled: "border-emerald-500/40 bg-emerald-500/[0.07] hover:border-emerald-400/60 dark:border-emerald-400/35 dark:bg-emerald-400/[0.08]",
  focusWithin: "focus-within:border-emerald-400/55 focus-within:ring-2 focus-within:ring-emerald-400/15",
  iconText: "text-emerald-600 dark:text-emerald-400",
  accentText: "text-emerald-600 dark:text-emerald-400",
  badge: "border-emerald-500/35 bg-emerald-500/[0.14] text-emerald-600 dark:border-emerald-400/35 dark:bg-emerald-400/[0.14] dark:text-emerald-300",
  checkBadge: "bg-emerald-500/[0.2] text-emerald-600 dark:bg-emerald-400/[0.22] dark:text-emerald-300",
  dot: "bg-emerald-400",
};

const GOLD_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#d8b36a",
  tile: "border-gold/30 bg-gold/[0.13] text-gold-deep dark:border-gold/30 dark:bg-gold/[0.14] dark:text-gold",
  tileActive: "border-gold/55 bg-gold/[0.22] text-gold-deep shadow-[0_0_12px_-3px_rgba(216,179,106,0.45)] dark:text-gold",
  cardFilled: "border-gold/40 bg-gold/[0.06] hover:border-gold/60 dark:bg-gold/[0.08]",
  focusWithin: "focus-within:border-gold/50 focus-within:ring-2 focus-within:ring-gold/15",
  iconText: "text-gold-deep dark:text-gold",
  accentText: "text-gold-deep dark:text-gold",
  badge: "border-gold/35 bg-gold/[0.12] text-gold-deep dark:text-gold",
  checkBadge: "bg-gold/[0.18] text-gold-deep dark:text-gold",
  dot: "bg-gold-strong",
};

const YELLOW_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#fbbf24",
  tile: "border-amber-500/25 bg-amber-500/[0.13] text-amber-600 dark:border-amber-400/25 dark:bg-amber-400/[0.14] dark:text-amber-400",
  tileActive: "border-amber-500/50 bg-amber-500/[0.22] text-amber-600 shadow-[0_0_12px_-3px_rgba(251,191,36,0.45)] dark:border-amber-400/55 dark:bg-amber-400/[0.24] dark:text-amber-300",
  cardFilled: "border-amber-500/40 bg-amber-500/[0.07] hover:border-amber-400/60 dark:border-amber-400/35 dark:bg-amber-400/[0.08]",
  focusWithin: "focus-within:border-amber-400/55 focus-within:ring-2 focus-within:ring-amber-400/15",
  iconText: "text-amber-600 dark:text-amber-400",
  accentText: "text-amber-600 dark:text-amber-400",
  badge: "border-amber-500/35 bg-amber-500/[0.14] text-amber-600 dark:border-amber-400/35 dark:bg-amber-400/[0.14] dark:text-amber-300",
  checkBadge: "bg-amber-500/[0.2] text-amber-600 dark:bg-amber-400/[0.22] dark:text-amber-300",
  dot: "bg-amber-400",
};

const ORANGE_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#fb923c",
  tile: "border-orange-500/25 bg-orange-500/[0.13] text-orange-600 dark:border-orange-400/25 dark:bg-orange-400/[0.14] dark:text-orange-400",
  tileActive: "border-orange-500/50 bg-orange-500/[0.22] text-orange-600 shadow-[0_0_12px_-3px_rgba(251,146,60,0.45)] dark:border-orange-400/55 dark:bg-orange-400/[0.24] dark:text-orange-300",
  cardFilled: "border-orange-500/40 bg-orange-500/[0.07] hover:border-orange-400/60 dark:border-orange-400/35 dark:bg-orange-400/[0.08]",
  focusWithin: "focus-within:border-orange-400/55 focus-within:ring-2 focus-within:ring-orange-400/15",
  iconText: "text-orange-600 dark:text-orange-400",
  accentText: "text-orange-600 dark:text-orange-400",
  badge: "border-orange-500/35 bg-orange-500/[0.14] text-orange-600 dark:border-orange-400/35 dark:bg-orange-400/[0.14] dark:text-orange-300",
  checkBadge: "bg-orange-500/[0.2] text-orange-600 dark:bg-orange-400/[0.22] dark:text-orange-300",
  dot: "bg-orange-400",
};

const PINK_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#f472b6",
  tile: "border-pink-500/25 bg-pink-500/[0.13] text-pink-600 dark:border-pink-400/25 dark:bg-pink-400/[0.14] dark:text-pink-400",
  tileActive: "border-pink-500/50 bg-pink-500/[0.22] text-pink-600 shadow-[0_0_12px_-3px_rgba(244,114,182,0.45)] dark:border-pink-400/55 dark:bg-pink-400/[0.24] dark:text-pink-300",
  cardFilled: "border-pink-500/40 bg-pink-500/[0.07] hover:border-pink-400/60 dark:border-pink-400/35 dark:bg-pink-400/[0.08]",
  focusWithin: "focus-within:border-pink-400/55 focus-within:ring-2 focus-within:ring-pink-400/15",
  iconText: "text-pink-600 dark:text-pink-400",
  accentText: "text-pink-600 dark:text-pink-400",
  badge: "border-pink-500/35 bg-pink-500/[0.14] text-pink-600 dark:border-pink-400/35 dark:bg-pink-400/[0.14] dark:text-pink-300",
  checkBadge: "bg-pink-500/[0.2] text-pink-600 dark:bg-pink-400/[0.22] dark:text-pink-300",
  dot: "bg-pink-400",
};

const PROFIT_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#49b675",
  tile: "border-profit/30 bg-profit/[0.13] text-profit",
  tileActive: "border-profit/55 bg-profit/[0.22] text-profit shadow-[0_0_12px_-3px_rgba(73,182,117,0.45)]",
  cardFilled: "border-profit/40 bg-profit/[0.06] hover:border-profit/60 dark:bg-profit/[0.08]",
  focusWithin: "focus-within:border-profit/50 focus-within:ring-2 focus-within:ring-profit/15",
  iconText: "text-profit",
  accentText: "text-profit",
  badge: "border-profit/35 bg-profit/[0.12] text-profit",
  checkBadge: "bg-profit/[0.18] text-profit",
  dot: "bg-profit",
};

const LOSS_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#e06c75",
  tile: "border-loss/30 bg-loss/[0.13] text-loss",
  tileActive: "border-loss/55 bg-loss/[0.22] text-loss shadow-[0_0_12px_-3px_rgba(224,108,117,0.45)]",
  cardFilled: "border-loss/40 bg-loss/[0.06] hover:border-loss/60 dark:bg-loss/[0.08]",
  focusWithin: "focus-within:border-loss/50 focus-within:ring-2 focus-within:ring-loss/15",
  iconText: "text-loss",
  accentText: "text-loss",
  badge: "border-loss/35 bg-loss/[0.12] text-loss",
  checkBadge: "bg-loss/[0.18] text-loss",
  dot: "bg-loss",
};

const NEUTRAL_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#94a3b8",
  tile: "border-slate-500/25 bg-slate-500/[0.12] text-slate-600 dark:border-slate-400/25 dark:bg-slate-400/[0.12] dark:text-slate-300",
  tileActive: "border-slate-500/45 bg-slate-500/[0.2] text-slate-700 dark:border-slate-400/50 dark:bg-slate-400/[0.22] dark:text-slate-200",
  cardFilled: "border-line-strong bg-raised hover:border-gold/45",
  focusWithin: "focus-within:border-gold/50 focus-within:ring-2 focus-within:ring-gold/15",
  iconText: "text-slate-600 dark:text-slate-300",
  accentText: "text-ink",
  badge: "border-line-strong bg-raised text-muted",
  checkBadge: "bg-ink/[0.12] text-ink",
  dot: "bg-slate-400",
};

export const GLASS_HUES: Record<GlassHueId, GlassHueToken> = {
  blue: { id: "blue", ...BLUE_TOKEN },
  indigo: { id: "indigo", ...INDIGO_TOKEN },
  purple: { id: "purple", ...PURPLE_TOKEN },
  teal: { id: "teal", ...TEAL_TOKEN },
  mint: { id: "mint", ...MINT_TOKEN },
  green: { id: "green", ...PROFIT_TOKEN },
  yellow: { id: "yellow", ...YELLOW_TOKEN },
  orange: { id: "orange", ...ORANGE_TOKEN },
  red: { id: "red", ...LOSS_TOKEN },
  pink: { id: "pink", ...PINK_TOKEN },
  gold: { id: "gold", ...GOLD_TOKEN },
  gray: { id: "gray", ...NEUTRAL_TOKEN },
};

/**
 * Canonical hue mapping for all Daily Bias concept cards.
 * Distinct Apple SF-Symbols-inspired semantic hues per category.
 */
export const CONCEPT_CARD_HUES: Record<string, GlassHueId> = {
  htf_bias: "gold",
  market_phase: "blue",
  large_smt: "purple",
  small_smt: "teal",
  liquidity: "mint",
  pd_arrays: "orange",
  ny_manipulation: "red",
  htf_timeframes: "indigo",
  market_structure: "gold",
  po3: "pink",
  session_context: "yellow",
  first_pfvg: "green",
  delivery: "blue",
  execution_state: "purple",
};

const ACCENT_TO_HUE: Record<DailyBiasAccentId, GlassHueId> = {
  gold: "gold",
  emerald: "green",
  sky: "blue",
  violet: "purple",
  rose: "red",
  amber: "orange",
  slate: "gray",
};

export function getConceptHue(categoryId?: string, accentColor?: DailyBiasAccentId): GlassHueToken {
  if (categoryId && CONCEPT_CARD_HUES[categoryId]) {
    return GLASS_HUES[CONCEPT_CARD_HUES[categoryId]!];
  }
  if (accentColor && ACCENT_TO_HUE[accentColor]) {
    return GLASS_HUES[ACCENT_TO_HUE[accentColor]];
  }
  return GLASS_HUES.gold;
}

export const FIELD_HUES = {
  entry: GLASS_HUES.blue,
  exit: GLASS_HUES.purple,
  stopLoss: GLASS_HUES.red,
  takeProfit: GLASS_HUES.green,
  mfe: GLASS_HUES.mint,
  mae: GLASS_HUES.orange,
  more: GLASS_HUES.gray,
  chart: GLASS_HUES.gold,
} as const;

export const HIG_FONT_FAMILY =
  'var(--font-sans), Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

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
  /** Translucent modal material in Dark Mode; warm paper surface in Light Mode */
  modal:
    "rounded-[28px] bg-surface dark:bg-surface/92 dark:backdrop-blur-[40px] dark:backdrop-saturate-[180%] " +
    "border border-line shadow-[0_24px_64px_-24px_rgba(48,40,24,0.28)] " +
    "dark:border-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_36px_96px_-16px_rgba(0,0,0,0.82)]",
  /** Grouped inset container: concentric 20px radius, warm paper card in Light Mode */
  group:
    "rounded-[20px] border border-line bg-raised shadow-panel dark:border-white/[0.07] dark:bg-raised/70 dark:shadow-none overflow-hidden",
  /** 0.5px system hairline divider */
  hairline: "border-line dark:border-white/[0.08]",
  hairlineBg: "bg-line dark:bg-white/[0.08]",
  /** Neutral segmented control track (36px, 10px radius) */
  segmentTrack:
    "rounded-[10px] border border-line bg-surface p-[2px] dark:border-white/[0.08] dark:bg-canvas/80",
  /** Raised neutral segmented thumb */
  segmentThumb:
    "rounded-[8px] border border-line/70 bg-raised shadow-panel dark:border-transparent dark:bg-overlay dark:shadow-[0_1px_4px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.1)]",
} as const;

export type SettingsTileHue = "blue" | "orange" | "indigo" | "red" | "green" | "gray";

export const SETTINGS_TILE_BG: Record<SettingsTileHue, string> = {
  blue: "bg-sky-500 text-white",
  orange: "bg-orange-500 text-white",
  indigo: "bg-indigo-500 text-white",
  red: "bg-loss text-white",
  green: "bg-profit text-white",
  gray: "bg-slate-500 text-white",
};

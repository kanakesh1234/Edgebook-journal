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

const GOLD_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#d8b36a",
  tile: "border-line bg-surface text-muted",
  tileActive: "border-gold/45 bg-gold/[0.14] text-gold-deep dark:text-gold",
  cardFilled: "border-gold/40 bg-gold/[0.06] hover:border-gold/60 dark:bg-gold/[0.08]",
  focusWithin: "focus-within:border-gold/50 focus-within:ring-2 focus-within:ring-gold/15",
  iconText: "text-gold-deep dark:text-gold",
  accentText: "text-gold-deep dark:text-gold",
  badge: "border-gold/35 bg-gold/[0.12] text-gold-deep dark:text-gold",
  checkBadge: "bg-gold/[0.18] text-gold-deep dark:text-gold",
  dot: "bg-gold-strong",
};

const PROFIT_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#49b675",
  tile: "border-line bg-surface text-muted",
  tileActive: "border-profit/45 bg-profit/[0.14] text-profit",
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
  tile: "border-line bg-surface text-muted",
  tileActive: "border-loss/45 bg-loss/[0.14] text-loss",
  cardFilled: "border-loss/40 bg-loss/[0.06] hover:border-loss/60 dark:bg-loss/[0.08]",
  focusWithin: "focus-within:border-loss/50 focus-within:ring-2 focus-within:ring-loss/15",
  iconText: "text-loss",
  accentText: "text-loss",
  badge: "border-loss/35 bg-loss/[0.12] text-loss",
  checkBadge: "bg-loss/[0.18] text-loss",
  dot: "bg-loss",
};

const NEUTRAL_TOKEN: Omit<GlassHueToken, "id"> = {
  hex: "#a8a399",
  tile: "border-line bg-surface text-muted",
  tileActive: "border-line-strong bg-overlay text-ink",
  cardFilled: "border-line-strong bg-raised hover:border-gold/45",
  focusWithin: "focus-within:border-gold/50 focus-within:ring-2 focus-within:ring-gold/15",
  iconText: "text-muted",
  accentText: "text-ink",
  badge: "border-line-strong bg-raised text-muted",
  checkBadge: "bg-ink/[0.12] text-ink",
  dot: "bg-muted",
};

export const GLASS_HUES: Record<GlassHueId, GlassHueToken> = {
  blue: { id: "blue", ...GOLD_TOKEN },
  indigo: { id: "indigo", ...GOLD_TOKEN },
  purple: { id: "purple", ...GOLD_TOKEN },
  teal: { id: "teal", ...GOLD_TOKEN },
  mint: { id: "mint", ...GOLD_TOKEN },
  green: { id: "green", ...PROFIT_TOKEN },
  yellow: { id: "yellow", ...GOLD_TOKEN },
  orange: { id: "orange", ...GOLD_TOKEN },
  red: { id: "red", ...LOSS_TOKEN },
  pink: { id: "pink", ...GOLD_TOKEN },
  gold: { id: "gold", ...GOLD_TOKEN },
  gray: { id: "gray", ...NEUTRAL_TOKEN },
};

/**
 * Canonical hue mapping for all Daily Bias concept cards.
 * Restrained Edgebook family: neutral at rest, warm gold when filled.
 */
export const CONCEPT_CARD_HUES: Record<string, GlassHueId> = {
  htf_bias: "gold",
  market_phase: "gold",
  large_smt: "gold",
  small_smt: "gold",
  liquidity: "gold",
  pd_arrays: "gold",
  ny_manipulation: "gold",
  htf_timeframes: "gold",
  market_structure: "gold",
  po3: "gold",
  session_context: "gold",
  first_pfvg: "gold",
  delivery: "gold",
  execution_state: "gold",
};

const ACCENT_TO_HUE: Record<DailyBiasAccentId, GlassHueId> = {
  gold: "gold",
  emerald: "green",
  sky: "gold",
  violet: "gold",
  rose: "red",
  amber: "gold",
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
  entry: GLASS_HUES.gold,
  exit: GLASS_HUES.gray,
  stopLoss: GLASS_HUES.red,
  takeProfit: GLASS_HUES.green,
  mfe: GLASS_HUES.green,
  mae: GLASS_HUES.red,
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

export const HIG_SURFACE = {
  modal: "rounded-[28px] border border-line bg-surface shadow-modal",
  group: "rounded-[20px] border border-line bg-raised overflow-hidden",
  hairline: "border-line-soft",
  hairlineBg: "bg-line-soft",
  segmentTrack: "rounded-[12px] border border-line bg-raised p-1",
  segmentThumb: "rounded-[9px] border border-line-strong bg-surface shadow-sm",
} as const;

export type SettingsTileHue = "blue" | "orange" | "indigo" | "red" | "green" | "gray";

export const SETTINGS_TILE_BG: Record<SettingsTileHue, string> = {
  blue: "bg-gold text-on-gold",
  orange: "bg-gold text-on-gold",
  indigo: "bg-gold text-on-gold",
  red: "bg-loss text-white",
  green: "bg-profit text-white",
  gray: "bg-overlay text-ink",
};

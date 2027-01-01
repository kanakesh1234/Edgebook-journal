/**
 * Daily Bias & Dynamic ICT Market Narrative — domain model, customisable schema,
 * DST-aware America/New_York session engine, and immutable snapshot helpers.
 *
 * Design principles:
 * - Fast capture first (10–20s for Level 1 Quick Capture; zero mandatory extras).
 * - Strictly separate Large SMT (HTF: Daily/4H/1H/15M/5M) and Small SMT (1M + Body/Wick).
 * - Immutable Original Plan snapshot frozen once on first Step 1 continue/save;
 *   subsequent edits update Current Market Read without overwriting history.
 * - Self-describing snapshots ({ id, label }) ensure renaming, disabling, or deleting
 *   customisable options never mutates historical trade plans.
 * - Extensible session architecture (NY implemented now; London can plug in cleanly later).
 */

export type DailyBiasTier = "quick" | "more" | "advanced" | "hidden";
export type DailyBiasTone = "neutral" | "bull" | "bear" | "gold";

export type DailyBiasIconId =
  | "trend"
  | "wave"
  | "layers"
  | "crosshair"
  | "droplet"
  | "blocks"
  | "bolt"
  | "compass"
  | "clock"
  | "spark"
  | "mind"
  | "target";

export type DailyBiasAccentId =
  | "gold"
  | "emerald"
  | "rose"
  | "amber"
  | "sky"
  | "violet"
  | "slate";

export interface DailyBiasOption {
  id: string;
  label: string;
  shortLabel?: string;
  description?: string;
  enabled: boolean;
  tone?: DailyBiasTone;
  /** Optional accent color token for option tinting. */
  color?: DailyBiasAccentId;
  builtIn?: boolean;
}

export interface DailyBiasOptionGroup {
  id: string;
  name: string;
  select: "single" | "multi";
  options: DailyBiasOption[];
  /** Optional per-selected-option state group (e.g., Swept / Unswept / Developing). */
  stateOptions?: DailyBiasOption[];
}

export type BuiltInCategoryId =
  | "htf_bias"
  | "market_phase"
  | "large_smt"
  | "small_smt"
  | "liquidity"
  | "pd_arrays"
  | "ny_manipulation"
  | "htf_timeframes"
  | "market_structure"
  | "po3"
  | "session_context"
  | "first_pfvg"
  | "delivery";

export interface DailyBiasCategoryConfig {
  id: string;
  label: string;
  description?: string;
  tier: DailyBiasTier;
  order: number;
  builtIn: boolean;
  /** Optional SF-Symbol-style icon id for the category tile. */
  icon?: DailyBiasIconId;
  /** Optional accent color for the category tile icon badge. */
  accentColor?: DailyBiasAccentId;
  /** Custom categories only: "single" | "multi" | "text". Built-in categories use specialized renderers. */
  kind?: "single" | "multi" | "text";
  /** Show in collapsed summary / review. Default true. */
  showInSummary?: boolean;
  /** Optional options list (used by built-in option-driven categories and legacy custom categories). */
  options?: DailyBiasOption[];
  /** Optional structured sub-parts (groups of options + optional per-option state) for custom categories. */
  groups?: DailyBiasOptionGroup[];
  /** Optional preferred default option id (e.g., preferred SMT pair). */
  defaultOptionId?: string;
}

export interface DailyBiasSummaryFieldConfig {
  id: string;
  label: string;
  enabled: boolean;
  order: number;
}

export interface DailyBiasLearnedCounts {
  largeSmtPair?: Record<string, { label: string; n: number }>;
  largeSmtTimeframe?: Record<string, { label: string; n: number }>;
  smallSmtPair?: Record<string, { label: string; n: number }>;
  smallSmtType?: Record<string, number>;
}

/**
 * Transparent learned defaults derived strictly from previously CONFIRMED plans/trades.
 * Never silently persisted as confirmed facts — only offered/applied as editable defaults
 * when the trader activates that section.
 */
export interface DailyBiasLearnedDefaults {
  largeSmtPair?: LabeledValue | null;
  largeSmtTimeframe?: LabeledValue | null;
  smallSmtPair?: LabeledValue | null;
  smallSmtType?: SmallSmtType | null;
  counts?: DailyBiasLearnedCounts;
  updatedAt: number;
}

export interface DailyBiasConfig {
  v: 1;
  /** Non-destructive schema version (2 adds icons, accent colors, and category sub-part groups). */
  schemaVersion?: 2;
  updatedAt: number;
  categories: DailyBiasCategoryConfig[];
  /** Built-in category IDs explicitly deleted by the user (restored on Reset to defaults). */
  deletedCategoryIds?: string[];
  /** Customisable collapsed-summary labels, visibility, and display order (Large SMT & Small SMT separate). */
  summaryFields?: DailyBiasSummaryFieldConfig[];
  /** Customisable Large SMT timeframes (1M is reserved exclusively for Small SMT). */
  largeSmtTimeframes: DailyBiasOption[];
  /** Customisable SMT comparison pairs (plus built-in Custom Pair free input). */
  smtPairs: DailyBiasOption[];
  /** Preferred default SMT pair id (optional explicit user preference). */
  defaultSmtPairId?: string;
  /** Frequently repeated confirmed selections learned progressively across sessions. */
  learnedDefaults?: DailyBiasLearnedDefaults;
  /** Customisable 1st P.FVG session anchors (defaults to 9:30 NY Open 1m). */
  firstPfvgAnchors: DailyBiasOption[];
  defaultFirstPfvgAnchorId?: string;
  /** Customisable NY Manipulation target options. */
  manipulationTargets: DailyBiasOption[];
  /** Customisable NY Manipulation observed status options. */
  manipulationStatuses: DailyBiasOption[];
  /** Customisable Liquidity sweep status options. */
  liquidityStatuses: DailyBiasOption[];
}

/* ------------------------ Session Classification ------------------------ */

export type NyPrimarySession = "premarket" | "ny_opening" | "post_opening" | "outside_ny";
export type NyStrategyWindow = "opening_manipulation" | "main_entry" | null;

export interface SessionClassification {
  /** Extensible market namespace (NY now; London can be added later without mixing). */
  market: "ny";
  primary: NyPrimarySession;
  primaryLabel: string;
  killZoneActive: boolean;
  killZoneLabel: string;
  /** Separate strategy-context indicator (9:30–9:40 manipulation / 9:40–9:50 main entry). */
  strategyWindow: NyStrategyWindow;
  strategyWindowLabel: string | null;
  /** Formatted New York clock time, e.g. "9:35 AM". */
  nyTime: string;
  /** 24-hour "HH:MM" in America/New_York. */
  nyTime24: string;
  capturedAt: number;
}

const NY_PRIMARY_LABELS: Record<NyPrimarySession, string> = {
  premarket: "Premarket",
  ny_opening: "NY Opening",
  post_opening: "Post-Opening",
  outside_ny: "Outside NY",
};

/** Extract New York hours & minutes using Intl with automatic DST handling. */
export function getNyClock(input: Date | number = Date.now()): {
  hour: number;
  minute: number;
  nyTime: string;
  nyTime24: string;
} {
  const date = input instanceof Date ? input : new Date(input);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(date);
    const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return formatClockParts(hour, minute);
  } catch {
    return formatClockParts(date.getHours(), date.getMinutes());
  }
}

function formatClockParts(hour: number, minute: number) {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(m).padStart(2, "0");
  const hh = String(h).padStart(2, "0");
  return {
    hour: h,
    minute: m,
    nyTime: `${h12}:${mm} ${suffix}`,
    nyTime24: `${hh}:${mm}`,
  };
}

/**
 * Classify a New York time (either a live Date/timestamp or an explicit "HH:MM" NY entry time)
 * using the user's confirmed overlapping session boundaries:
 * - Primary Session:
 *   - Premarket: 07:00 – 09:30 NY
 *   - NY Opening: 09:30 – 10:00 NY
 *   - Post-Opening: 10:00 – 12:00 NY
 *   - Outside NY: all other times
 * - Kill Zone (overlapping):
 *   - NY Kill Zone Active: 08:30 – 11:00 NY
 * - Strategy-Context Indicators (kept separate from general session):
 *   - 09:30 – 09:40: Opening manipulation context
 *   - 09:40 – 09:50: Main entry window
 */
export function classifyNySessionFromMinutes(
  totalMinutes: number,
  capturedAt = Date.now(),
): SessionClassification {
  const mins = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  const clock = formatClockParts(hour, minute);

  let primary: NyPrimarySession = "outside_ny";
  if (mins >= 7 * 60 && mins < 9 * 60 + 30) {
    primary = "premarket";
  } else if (mins >= 9 * 60 + 30 && mins < 10 * 60) {
    primary = "ny_opening";
  } else if (mins >= 10 * 60 && mins < 12 * 60) {
    primary = "post_opening";
  }

  const killZoneActive = mins >= 8 * 60 + 30 && mins < 11 * 60;

  let strategyWindow: NyStrategyWindow = null;
  let strategyWindowLabel: string | null = null;
  if (mins >= 9 * 60 + 30 && mins < 9 * 60 + 40) {
    strategyWindow = "opening_manipulation";
    strategyWindowLabel = "9:30–9:40 Manipulation";
  } else if (mins >= 9 * 60 + 40 && mins < 9 * 60 + 50) {
    strategyWindow = "main_entry";
    strategyWindowLabel = "9:40–9:50 Entry Window";
  }

  return {
    market: "ny",
    primary,
    primaryLabel: NY_PRIMARY_LABELS[primary],
    killZoneActive,
    killZoneLabel: killZoneActive ? "NY Kill Zone" : "Kill Zone Inactive",
    strategyWindow,
    strategyWindowLabel,
    nyTime: clock.nyTime,
    nyTime24: clock.nyTime24,
    capturedAt,
  };
}

export function classifyNySession(input: Date | number = Date.now()): SessionClassification {
  const ts = input instanceof Date ? input.getTime() : input;
  const clock = getNyClock(ts);
  return classifyNySessionFromMinutes(clock.hour * 60 + clock.minute, ts);
}

/** Classify a completed trade's actual entry time ("HH:MM" in America/New_York). */
export function classifyNySessionFromEntryTime(
  entryTime?: string | null,
  fallbackTimestamp?: number,
): SessionClassification | null {
  if (entryTime && entryTime.trim()) {
    const m = /^(\d{1,2}):(\d{2})/.exec(entryTime.trim());
    if (m) {
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (Number.isFinite(h) && Number.isFinite(min) && h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return classifyNySessionFromMinutes(h * 60 + min, fallbackTimestamp ?? Date.now());
      }
    }
  }
  return null;
}

export function formatSessionBadge(s: SessionClassification): string {
  return s.killZoneActive ? `${s.primaryLabel} · NY Kill Zone` : s.primaryLabel;
}

export function isActiveNyTradingPeriod(s: SessionClassification): boolean {
  return s.primary !== "outside_ny" || s.killZoneActive;
}

/* ------------------------ Self-Describing Value Model ------------------------ */

/** Stores both stable id and captured label so renaming/deleting config never mutates history. */
export interface LabeledValue {
  id: string;
  label: string;
}

export type SmtDirection = "bullish" | "bearish" | "developing" | "none";
export type SmallSmtType = "body" | "wick";
export type SmtDevelopingStatus = "forming_at_level" | "awaiting_sweep" | "unconfirmed";
export type LiquiditySide = "bsl" | "ssl";

export interface LargeSmtRead {
  direction: SmtDirection | null;
  timeframe?: LabeledValue | null;
  pair?: LabeledValue | null;
  customPair?: string;
  leaderInstrument?: string;
  laggardInstrument?: string;
  status?: "valid" | "confirmed" | "invalidated" | null;
  developingStatus?: SmtDevelopingStatus | null;
  note?: string;
}

export interface SmallSmtRead {
  direction: SmtDirection | null;
  /** Locked to 1M for entry-level Small SMT. */
  timeframe: "1M";
  /** Single-select, optional, toggle-to-clear. */
  smtType?: SmallSmtType | null;
  pair?: LabeledValue | null;
  customPair?: string;
  leaderInstrument?: string;
  laggardInstrument?: string;
  sweptLiquidity?: string;
  afterSweep?: boolean | null;
  displacementFollowed?: boolean | null;
  outcome?: "respected" | "invalidated" | null;
  developingStatus?: SmtDevelopingStatus | null;
  note?: string;
}

export interface LiquiditySelection {
  id: string;
  label: string;
  status?: LabeledValue | null;
}

export interface PdArraySelection {
  id: string;
  label: string;
  direction?: "bullish" | "bearish" | null;
  state?: "fresh" | "mitigated" | "invalidated" | null;
  zone?: "premium" | "discount" | null;
  timeframeTier?: "htf" | "ltf" | null;
}

export interface NyManipulationRead {
  expectedDirection?: LabeledValue | null;
  expectedTarget?: LabeledValue | null;
  customTarget?: string;
  observedStatus?: LabeledValue | null;
  expectedDelivery?: LabeledValue | null;
  note?: string;
}

export interface FirstPfvgRead {
  direction?: "bullish" | "bearish" | "none" | null;
  anchor?: LabeledValue | null;
  ceLevel?: string;
  status?: "respected" | "inverted" | "testing" | null;
  gapTags?: LabeledValue[];
  note?: string;
}

export interface DeliveryRead {
  drawOnLiquidity?: string;
  primaryTarget?: string;
  secondaryTarget?: string;
  invalidation?: string;
  bullishScenario?: string;
  bearishScenario?: string;
  biasChangeCondition?: string;
}

export interface DailyBiasRead {
  /** Level 1: Higher-timeframe primary bias (Daily). */
  dailyBias?: LabeledValue | null;
  dailyBiasNote?: string;
  /** Level 2: Individual HTF biases (4H, 1H, 15M). */
  timeframes?: {
    h4?: LabeledValue | null;
    h1?: LabeledValue | null;
    m15?: LabeledValue | null;
  };
  /** Level 1: Market phase + phase-specific conditional context. */
  marketPhase?: LabeledValue | null;
  marketPhaseContext?: LabeledValue | null;
  /** Level 1: Strictly separated Large SMT (HTF) and Small SMT (1M). */
  largeSmt?: LargeSmtRead;
  smallSmt?: SmallSmtRead;
  /** Level 1: Primary liquidity side (BSL vs SSL) governing contextual reference levels. */
  liquiditySide?: LiquiditySide | null;
  /** Level 1 + 2: Liquidity reference levels with per-item sweep status. */
  liquidity?: LiquiditySelection[];
  /** Level 1 + 3: PD Arrays with per-item applicable modifiers. */
  pdArrays?: PdArraySelection[];
  /** Level 1 (NY active) / Level 2: Expected vs. Observed NY Manipulation. */
  nyManipulation?: NyManipulationRead;
  /** Level 2: Market Structure tags + Premium/Equilibrium/Discount. */
  structureTags?: LabeledValue[];
  dealingZone?: LabeledValue | null;
  /** Level 2: Power of Three / AMD (kept separate from Market Phase). */
  po3?: LabeledValue | null;
  /** Level 2: Session & Time context tags. */
  sessionTags?: LabeledValue[];
  /** Level 2: 1st P.FVG & Opening Gap. */
  firstPfvg?: FirstPfvgRead;
  /** Level 2 + 3: Directional Delivery & Scenarios. */
  delivery?: DeliveryRead;
  /** User-created custom category answers keyed by categoryId. */
  custom?: Record<string, DailyBiasCustomCategoryRead>;
}

export interface DailyBiasCustomGroupSelection {
  id: string;
  label: string;
  state?: LabeledValue | null;
}

export interface DailyBiasCustomGroupRead {
  groupName: string;
  selections: DailyBiasCustomGroupSelection[];
}

export interface DailyBiasCustomCategoryRead {
  categoryLabel: string;
  values?: LabeledValue[];
  text?: string;
  groupValues?: Record<string, DailyBiasCustomGroupRead>;
}

export interface DailyBiasSnapshot {
  read: DailyBiasRead;
  quickRead?: string;
  capturedAt: number;
  session: SessionClassification;
}

export interface DailyBiasAnalysis {
  v: 1;
  /** Living Current Market Read — updated freely as the session develops. */
  current: DailyBiasRead;
  /** Immutable Original Plan — frozen once on first Step 1 continue/save, never overwritten. */
  initialSnapshot?: DailyBiasSnapshot;
  updatedAt: number;
}

/* ------------------------ Built-In Default Schema ------------------------ */

const opt = (id: string, label: string, tone?: DailyBiasTone, shortLabel?: string): DailyBiasOption => ({
  id,
  label,
  ...(shortLabel ? { shortLabel } : {}),
  ...(tone ? { tone } : {}),
  enabled: true,
  builtIn: true,
});

export const DEFAULT_CATEGORY_VISUALS: Record<string, { icon: DailyBiasIconId; accentColor: DailyBiasAccentId }> = {
  htf_bias: { icon: "trend", accentColor: "gold" },
  market_phase: { icon: "wave", accentColor: "sky" },
  smt: { icon: "layers", accentColor: "violet" },
  large_smt: { icon: "layers", accentColor: "violet" },
  small_smt: { icon: "crosshair", accentColor: "sky" },
  liquidity: { icon: "droplet", accentColor: "emerald" },
  pd_arrays: { icon: "blocks", accentColor: "amber" },
  ny_manipulation: { icon: "bolt", accentColor: "rose" },
  htf_timeframes: { icon: "layers", accentColor: "sky" },
  market_structure: { icon: "compass", accentColor: "gold" },
  po3: { icon: "spark", accentColor: "violet" },
  session_context: { icon: "clock", accentColor: "amber" },
  first_pfvg: { icon: "target", accentColor: "emerald" },
  delivery: { icon: "droplet", accentColor: "gold" },
  execution_state: { icon: "mind", accentColor: "gold" },
};

export function defaultDailyBiasConfig(): DailyBiasConfig {
  return {
    v: 1,
    schemaVersion: 2,
    updatedAt: 0,
    categories: [
      {
        id: "htf_bias",
        label: "Daily Bias",
        tier: "quick",
        order: 0,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("bullish", "Bullish", "bull", "Bull"),
          opt("bearish", "Bearish", "bear", "Bear"),
          opt("neutral", "Neutral", "neutral", "Neutral"),
          opt("unclear", "Unclear", "neutral", "Unclear"),
        ],
      },
      {
        id: "market_phase",
        label: "Market Phase",
        tier: "quick",
        order: 1,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("expansion", "Expansion", "gold"),
          opt("retracement", "Retracement"),
          opt("consolidation", "Consolidation"),
          opt("reversal", "Reversal", "gold"),
          opt("accumulation", "Accumulation"),
          opt("distribution", "Distribution"),
          opt("reaccumulation", "Reaccumulation"),
          opt("redistribution", "Redistribution"),
        ],
      },
      {
        id: "large_smt",
        label: "Large SMT",
        tier: "quick",
        order: 2,
        builtIn: true,
        showInSummary: true,
      },
      {
        id: "small_smt",
        label: "Small SMT",
        tier: "quick",
        order: 3,
        builtIn: true,
        showInSummary: true,
      },
      {
        id: "liquidity",
        label: "Liquidity",
        tier: "quick",
        order: 4,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("ssl", "SSL", "bull"),
          opt("bsl", "BSL", "bear"),
          opt("pdh", "PDH"),
          opt("pdl", "PDL"),
          opt("asian_high", "Asian High"),
          opt("asian_low", "Asian Low"),
          opt("london_high", "London High"),
          opt("london_low", "London Low"),
          opt("eqh", "EQH"),
          opt("eql", "EQL"),
          opt("pwh", "PWH"),
          opt("pwl", "PWL"),
          opt("internal", "Internal Liquidity", undefined, "Internal"),
          opt("external", "External Liquidity", undefined, "External"),
          opt("inducement", "Inducement"),
          opt("engineering", "Liquidity Engineering", undefined, "Engineering"),
        ],
      },
      {
        id: "pd_arrays",
        label: "PD Array",
        tier: "quick",
        order: 5,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("fvg", "FVG", "gold"),
          opt("ifvg", "IFVG", "gold"),
          opt("ob", "OB"),
          opt("breaker", "Breaker Block", undefined, "Breaker"),
          opt("bpr", "BPR"),
          opt("mitigation", "Mitigation Block", undefined, "Mitigation"),
          opt("rejection", "Rejection Block", undefined, "Rejection"),
          opt("vi", "Volume Imbalance", undefined, "VI"),
          opt("lv", "Liquidity Void", undefined, "LV"),
          opt("ce", "CE (50%)", undefined, "CE"),
          opt("propulsion", "Propulsion Block", undefined, "Propulsion"),
        ],
      },
      {
        id: "ny_manipulation",
        label: "NY Manipulation",
        tier: "quick",
        order: 6,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("upside", "Upside", "bull"),
          opt("downside", "Downside", "bear"),
          opt("unclear", "Unclear"),
          opt("none", "No clear expectation", undefined, "None"),
        ],
      },
      {
        id: "htf_timeframes",
        label: "4H · 1H · 15M Bias",
        tier: "more",
        order: 7,
        builtIn: true,
        showInSummary: true,
      },
      {
        id: "market_structure",
        label: "Market Structure",
        tier: "more",
        order: 8,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("bos", "BOS"),
          opt("mss", "MSS", "gold"),
          opt("cisd", "CISD", "gold"),
          opt("displacement", "Displacement"),
          opt("hh_hl", "HH / HL", "bull"),
          opt("lh_ll", "LH / LL", "bear"),
          opt("dealing_range", "Dealing Range"),
          opt("iof", "Institutional Order Flow", undefined, "IOF"),
          opt("internal_ext", "Internal / External"),
        ],
      },
      {
        id: "po3",
        label: "Power of Three (PO3)",
        tier: "more",
        order: 9,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("accumulation", "Accumulation"),
          opt("manipulation", "Manipulation", "gold"),
          opt("distribution", "Distribution", "bull"),
          opt("unclear", "Unclear"),
        ],
      },
      {
        id: "session_context",
        label: "Session Context",
        tier: "more",
        order: 10,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("ny_open_930", "9:30 NY Open", "gold"),
          opt("news_830", "8:30 News / Data"),
          opt("events_1000", "10:00 NY Events"),
          opt("rth_or", "RTH Opening Range", undefined, "RTH OR"),
          opt("judas_swing", "Judas Swing", "gold"),
          opt("macro_times", "Macro Times"),
          opt("ny_am", "NY AM"),
          opt("london", "London"),
          opt("asian", "Asian"),
          opt("prev_session_hl", "Prev Session H/L"),
          opt("session_liq", "Session Liquidity"),
        ],
      },
      {
        id: "first_pfvg",
        label: "1st P.FVG & Gaps",
        tier: "more",
        order: 11,
        builtIn: true,
        showInSummary: true,
        options: [
          opt("opening_gap", "Opening Gap"),
          opt("overnight_gap", "Overnight Gap"),
          opt("gap_fill", "Gap Fill"),
          opt("fvg_repricing", "FVG Repricing"),
          opt("first_ifvg", "1st Presented IFVG"),
        ],
      },
      {
        id: "delivery",
        label: "Draw & Narrative",
        tier: "more",
        order: 12,
        builtIn: true,
        showInSummary: true,
      },
    ],
    largeSmtTimeframes: [
      opt("daily", "Daily"),
      opt("4h", "4H"),
      opt("1h", "1H"),
      opt("15m", "15M"),
      opt("5m", "5M"),
    ],
    smtPairs: [
      opt("nq_es", "NQ / ES"),
      opt("nq_ym", "NQ / YM"),
      opt("es_ym", "ES / YM"),
    ],
    firstPfvgAnchors: [
      opt("ny_930_1m", "9:30 NY Open (1m)"),
      opt("ny_830_1m", "8:30 NY (1m)"),
      opt("midnight_open", "Midnight Open"),
    ],
    defaultFirstPfvgAnchorId: "ny_930_1m",
    manipulationTargets: [
      opt("ssl", "SSL"),
      opt("bsl", "BSL"),
      opt("pdh", "PDH"),
      opt("pdl", "PDL"),
      opt("asian_high", "Asian High"),
      opt("asian_low", "Asian Low"),
      opt("london_high", "London High"),
      opt("london_low", "London Low"),
      opt("eqh", "Equal Highs"),
      opt("eql", "Equal Lows"),
      opt("internal", "Internal Liquidity"),
      opt("external", "External Liquidity"),
    ],
    manipulationStatuses: [
      opt("not_started", "Not started"),
      opt("developing", "Developing", "gold"),
      opt("swept", "Liquidity swept", "bull"),
      opt("complete", "Manipulation complete", "bull"),
      opt("unclear", "Unclear"),
    ],
    liquidityStatuses: [
      opt("swept", "Swept", "bull"),
      opt("unswept", "Unswept", "neutral"),
      opt("developing", "Developing", "gold"),
    ],
    summaryFields: defaultSummaryFields(),
  };
}

export function defaultSummaryFields(): DailyBiasSummaryFieldConfig[] {
  return [
    { id: "daily_bias", label: "Daily Bias", enabled: true, order: 0 },
    { id: "market_phase", label: "Market Phase", enabled: true, order: 1 },
    { id: "large_smt", label: "Large SMT", enabled: true, order: 2 },
    { id: "small_smt", label: "Small SMT", enabled: true, order: 3 },
    { id: "liquidity", label: "Liquidity", enabled: true, order: 4 },
    { id: "pd_arrays", label: "PD Array", enabled: true, order: 5 },
    { id: "expected_delivery", label: "Expected Delivery", enabled: true, order: 6 },
    { id: "ny_manipulation", label: "NY Manipulation", enabled: true, order: 7 },
    { id: "htf_timeframes", label: "4H · 1H · 15M", enabled: true, order: 8 },
    { id: "market_structure", label: "Market Structure", enabled: true, order: 9 },
    { id: "po3", label: "Power of Three", enabled: true, order: 10 },
    { id: "session_context", label: "Session Context", enabled: true, order: 11 },
    { id: "first_pfvg", label: "1st P.FVG", enabled: true, order: 12 },
    { id: "delivery", label: "Draw & Narrative", enabled: true, order: 13 },
  ];
}

function enrichCategoryVisuals(cat: DailyBiasCategoryConfig): DailyBiasCategoryConfig {
  const visual = DEFAULT_CATEGORY_VISUALS[cat.id];
  return {
    ...cat,
    icon: cat.icon ?? visual?.icon ?? "spark",
    accentColor: cat.accentColor ?? visual?.accentColor ?? "gold",
  };
}

/**
 * Non-destructive migration from v1 config to schemaVersion 2.
 * Enriches categories with default icon/accent metadata and preserves all IDs, options, order,
 * and historical compatibility without mutating saved journal entries.
 */
export function migrateDailyBiasConfig(saved?: DailyBiasConfig | null): DailyBiasConfig {
  return resolveDailyBiasConfig(saved);
}

/** Merge any saved user customisation config with built-in defaults so newly introduced fields never break. */
export function resolveDailyBiasConfig(saved?: DailyBiasConfig | null): DailyBiasConfig {
  const base = defaultDailyBiasConfig();
  if (!saved) {
    return {
      ...base,
      categories: base.categories.map(enrichCategoryVisuals),
    };
  }

  const deletedSet = new Set(saved.deletedCategoryIds ?? []);
  const savedMap = new Map(saved.categories.map((c) => [c.id, c]));
  const legacySmt = savedMap.get("smt");

  const mergedBuiltIns = base.categories
    .filter((def) => def.id === "htf_bias" || !deletedSet.has(def.id))
    .map((def) => {
      const custom = savedMap.get(def.id);
      if (custom) {
        return enrichCategoryVisuals({
          ...def,
          ...custom,
          options: custom.options ?? def.options,
        });
      }
      // Non-destructively expand legacy combined "smt" entry into independent large_smt + small_smt
      if ((def.id === "large_smt" || def.id === "small_smt") && legacySmt) {
        return enrichCategoryVisuals({
          ...def,
          tier: legacySmt.tier,
          showInSummary: legacySmt.showInSummary ?? def.showInSummary,
          order: def.id === "large_smt" ? legacySmt.order : legacySmt.order + 0.5,
        });
      }
      return enrichCategoryVisuals(def);
    });

  const userCategories = saved.categories
    .filter((c) => !c.builtIn && c.id !== "smt" && !base.categories.some((b) => b.id === c.id))
    .map(enrichCategoryVisuals);
  const categories = [...mergedBuiltIns, ...userCategories]
    .sort((a, b) => a.order - b.order)
    .map((c, idx) => ({ ...c, order: idx }));

  // Merge built-in summary fields + any user-created custom categories
  const baseSummary = defaultSummaryFields();
  const savedSummaryMap = new Map((saved.summaryFields ?? []).map((f) => [f.id, f]));
  const mergedBuiltInSummary = baseSummary.map((def) => {
    const custom = savedSummaryMap.get(def.id);
    return custom ? { ...def, ...custom } : def;
  });
  const customSummaryFields: DailyBiasSummaryFieldConfig[] = userCategories.map((c, idx) => {
    const savedF = savedSummaryMap.get(c.id);
    return savedF
      ? { ...savedF }
      : {
          id: c.id,
          label: c.label,
          enabled: c.showInSummary !== false,
          order: baseSummary.length + idx,
        };
  });
  const summaryFields = [...mergedBuiltInSummary, ...customSummaryFields].sort((a, b) => a.order - b.order);

  // Enforce 1M exclusion from Large SMT timeframes
  const safeLargeTfs = (saved.largeSmtTimeframes?.length ? saved.largeSmtTimeframes : base.largeSmtTimeframes).filter(
    (tf) => tf.id.toLowerCase() !== "1m" && tf.label.trim().toUpperCase() !== "1M",
  );
  const deletedCategoryIds = saved.deletedCategoryIds?.length ? [...new Set(saved.deletedCategoryIds)] : undefined;

  return {
    v: 1,
    schemaVersion: 2,
    updatedAt: saved.updatedAt ?? 0,
    categories,
    ...(deletedCategoryIds ? { deletedCategoryIds } : {}),
    summaryFields,
    largeSmtTimeframes: safeLargeTfs.length ? safeLargeTfs : base.largeSmtTimeframes,
    smtPairs: saved.smtPairs?.length ? saved.smtPairs : base.smtPairs,
    defaultSmtPairId: saved.defaultSmtPairId ?? base.defaultSmtPairId,
    learnedDefaults: saved.learnedDefaults,
    firstPfvgAnchors: saved.firstPfvgAnchors?.length ? saved.firstPfvgAnchors : base.firstPfvgAnchors,
    defaultFirstPfvgAnchorId: saved.defaultFirstPfvgAnchorId ?? base.defaultFirstPfvgAnchorId,
    manipulationTargets: saved.manipulationTargets?.length ? saved.manipulationTargets : base.manipulationTargets,
    manipulationStatuses: saved.manipulationStatuses?.length ? saved.manipulationStatuses : base.manipulationStatuses,
    liquidityStatuses: saved.liquidityStatuses?.length ? saved.liquidityStatuses : base.liquidityStatuses,
  };
}

/* ------------------------ Empty State & Content Checks ------------------------ */

export function emptyDailyBiasRead(config?: DailyBiasConfig): DailyBiasRead {
  const pairOpt = config?.defaultSmtPairId
    ? config.smtPairs.find((p) => p.id === config.defaultSmtPairId && p.enabled)
    : null;
  return {
    largeSmt: { direction: null, pair: pairOpt ? { id: pairOpt.id, label: pairOpt.label } : null },
    smallSmt: { direction: null, timeframe: "1M", smtType: null, pair: pairOpt ? { id: pairOpt.id, label: pairOpt.label } : null },
    firstPfvg: undefined,
  };
}

export function emptyDailyBiasAnalysis(config?: DailyBiasConfig): DailyBiasAnalysis {
  return {
    v: 1,
    current: emptyDailyBiasRead(config),
    updatedAt: Date.now(),
  };
}

export function hasDailyBiasContent(read?: DailyBiasRead | null): boolean {
  if (!read) return false;
  if (read.dailyBias) return true;
  if (read.dailyBiasNote?.trim()) return true;
  if (read.timeframes && (read.timeframes.h4 || read.timeframes.h1 || read.timeframes.m15)) return true;
  if (read.marketPhase) return true;
  if (read.largeSmt?.direction) return true;
  if (read.smallSmt?.direction) return true;
  if (read.liquiditySide) return true;
  if (read.liquidity && read.liquidity.length > 0) return true;
  if (read.pdArrays && read.pdArrays.length > 0) return true;
  if (
    read.nyManipulation &&
    (read.nyManipulation.expectedDirection ||
      read.nyManipulation.expectedTarget ||
      read.nyManipulation.customTarget?.trim() ||
      read.nyManipulation.observedStatus ||
      read.nyManipulation.expectedDelivery ||
      read.nyManipulation.note?.trim())
  ) {
    return true;
  }
  if (read.structureTags && read.structureTags.length > 0) return true;
  if (read.dealingZone) return true;
  if (read.po3) return true;
  if (read.sessionTags && read.sessionTags.length > 0) return true;
  if (
    read.firstPfvg &&
    (read.firstPfvg.direction ||
      read.firstPfvg.status ||
      read.firstPfvg.anchor ||
      read.firstPfvg.ceLevel?.trim() ||
      (read.firstPfvg.gapTags && read.firstPfvg.gapTags.length > 0) ||
      read.firstPfvg.note?.trim())
  ) {
    return true;
  }
  if (
    read.delivery &&
    Object.values(read.delivery).some((v) => typeof v === "string" && v.trim().length > 0)
  ) {
    return true;
  }
  if (
    read.custom &&
    Object.values(read.custom).some(
      (c) =>
        (c.values && c.values.length > 0) ||
        Boolean(c.text?.trim()) ||
        Boolean(c.groupValues && Object.values(c.groupValues).some((g) => g.selections.length > 0)),
    )
  ) {
    return true;
  }
  return false;
}

/* ------------------------ Immutable Initial Snapshot ------------------------ */

function cloneRead(read: DailyBiasRead): DailyBiasRead {
  return JSON.parse(JSON.stringify(read)) as DailyBiasRead;
}

/**
 * Freeze the first Step 1 state as the immutable Original Plan snapshot.
 * If `initialSnapshot` already exists, returns `analysis` untouched — never overwrites or recreates it.
 */
export function ensureInitialSnapshot(
  analysis: DailyBiasAnalysis,
  quickRead?: string,
  now = Date.now(),
): DailyBiasAnalysis {
  if (analysis.initialSnapshot) return analysis;
  if (!hasDailyBiasContent(analysis.current) && !quickRead?.trim()) return analysis;
  return {
    ...analysis,
    initialSnapshot: {
      read: cloneRead(analysis.current),
      quickRead: quickRead?.trim() || undefined,
      capturedAt: now,
      session: classifyNySession(now),
    },
    updatedAt: now,
  };
}

export function hasNarrativeChanged(initial?: DailyBiasRead | null, current?: DailyBiasRead | null): boolean {
  if (!initial || !current) return false;
  return JSON.stringify(initial) !== JSON.stringify(current);
}

/* ------------------------ Summaries & Compatibility ------------------------ */

const SMT_DIR_SHORT: Record<SmtDirection, string> = {
  bullish: "Bull",
  bearish: "Bear",
  developing: "Dev",
  none: "None",
};

const SMT_DIR_LABEL: Record<SmtDirection, string> = {
  bullish: "Bullish",
  bearish: "Bearish",
  developing: "Developing",
  none: "No SMT",
};

export function formatLargeSmtSummary(smt?: LargeSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "Large: None";
  const parts = [`Large: ${SMT_DIR_SHORT[smt.direction]}`];
  if (smt.timeframe?.label) parts.push(smt.timeframe.label);
  const pairText = smt.customPair?.trim() || smt.pair?.label;
  if (pairText) parts.push(pairText);
  return parts.join(" ");
}

export function formatSmallSmtSummary(smt?: SmallSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "Small: None";
  const base = `Small: ${SMT_DIR_SHORT[smt.direction]} 1M`;
  if (smt.smtType === "body") return `${base} · Body SMT`;
  if (smt.smtType === "wick") return `${base} · Wick SMT`;
  return base;
}

export function formatSmtCombinedSummary(read: DailyBiasRead): string | null {
  const parts = [formatLargeSmtSummary(read.largeSmt), formatSmallSmtSummary(read.smallSmt)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function formatSmtDirectionLabel(dir?: SmtDirection | null): string {
  return dir ? SMT_DIR_LABEL[dir] : "";
}

export function formatLiquiditySummary(
  items?: LiquiditySelection[],
  side?: LiquiditySide | null,
): string | null {
  const sideLabel = side === "bsl" ? "BSL" : side === "ssl" ? "SSL" : null;
  if (!items?.length) return sideLabel;
  const formatted = items.slice(0, 2).map((i) => (i.status?.label ? `${i.label} ${i.status.label}` : i.label));
  const refs = items.length > 2 ? `${formatted.join(", ")} +${items.length - 2}` : formatted.join(", ");
  return sideLabel ? `${sideLabel} · ${refs}` : refs;
}

export function formatPdArraysSummary(items?: PdArraySelection[]): string | null {
  if (!items?.length) return null;
  const formatted = items.slice(0, 2).map((i) => i.label);
  return items.length > 2 ? `${formatted.join(", ")} +${items.length - 2}` : formatted.join(", ");
}

export function formatNyManipulationSummary(m?: NyManipulationRead | null): string | null {
  if (!m) return null;
  const target = m.customTarget?.trim() || m.expectedTarget?.label;
  const exp = [m.expectedDirection?.label, target ? `→ ${target}` : null].filter(Boolean).join(" ");
  const parts = [exp || null, m.observedStatus?.label || null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Synthesize a clean, human-readable one-line thesis when the user leaves Quick Read blank. */
export function synthesizeThesisFromDailyBias(read: DailyBiasRead): string {
  const parts: string[] = [];
  if (read.dailyBias) parts.push(`Daily Bias: ${read.dailyBias.label}`);
  if (read.marketPhase) {
    parts.push(
      read.marketPhaseContext?.label
        ? `${read.marketPhase.label} (${read.marketPhaseContext.label})`
        : read.marketPhase.label,
    );
  }
  const smt = formatSmtCombinedSummary(read);
  if (smt) parts.push(smt);
  const liq = formatLiquiditySummary(read.liquidity, read.liquiditySide);
  if (liq) parts.push(liq);
  const pds = formatPdArraysSummary(read.pdArrays);
  if (pds) parts.push(pds);
  const manip = formatNyManipulationSummary(read.nyManipulation);
  if (manip) parts.push(`NY Manip: ${manip}`);
  if (read.firstPfvg?.direction && read.firstPfvg.direction !== "none") {
    parts.push(`1st P.FVG ${read.firstPfvg.direction === "bullish" ? "Bullish" : "Bearish"}`);
  }
  if (read.delivery?.drawOnLiquidity?.trim()) {
    parts.push(`Draw: ${read.delivery.drawOnLiquidity.trim()}`);
  }
  if (read.custom) {
    for (const c of Object.values(read.custom)) {
      const formatted = formatCustomCategorySummary(c);
      if (formatted) parts.push(`${c.categoryLabel}: ${formatted}`);
    }
  }
  return parts.join(" · ");
}

export interface StructuredSummaryRow {
  id: string;
  label: string;
  value: string;
}

const DEVELOPING_STATUS_LABELS: Record<SmtDevelopingStatus, string> = {
  forming_at_level: "Forming at level",
  awaiting_sweep: "Awaiting sweep",
  unconfirmed: "Unconfirmed",
};

export function formatDevelopingStatusLabel(status?: SmtDevelopingStatus | null): string | null {
  return status ? DEVELOPING_STATUS_LABELS[status] : null;
}

function formatLargeSmtValue(smt?: LargeSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "None";
  const parts = [SMT_DIR_LABEL[smt.direction]];
  if (smt.timeframe?.label) parts.push(smt.timeframe.label);
  const pairText = smt.customPair?.trim() || smt.pair?.label;
  if (pairText) parts.push(pairText);
  if (smt.direction === "developing" && smt.developingStatus) {
    parts.push(DEVELOPING_STATUS_LABELS[smt.developingStatus]);
  } else if (smt.status) {
    parts.push(smt.status === "confirmed" ? "Confirmed" : smt.status === "valid" ? "Valid" : "Invalidated");
  }
  if (smt.leaderInstrument && smt.laggardInstrument && smt.direction !== "developing") {
    parts.push(`${smt.leaderInstrument} swept, ${smt.laggardInstrument} held`);
  }
  return parts.join(" · ");
}

function formatSmallSmtValue(smt?: SmallSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "None";
  const parts = [SMT_DIR_LABEL[smt.direction], "1M"];
  if (smt.smtType === "body") parts.push("Body");
  else if (smt.smtType === "wick") parts.push("Wick");
  const pairText = smt.customPair?.trim() || smt.pair?.label;
  if (pairText) parts.push(pairText);
  if (smt.direction === "developing" && smt.developingStatus) {
    parts.push(DEVELOPING_STATUS_LABELS[smt.developingStatus]);
  } else if (smt.outcome) {
    parts.push(smt.outcome === "respected" ? "Respected" : "Invalidated");
  }
  return parts.join(" · ");
}

/**
 * Build concise, user-ordered, user-labeled `Label: Value` summary rows
 * from structured DailyBiasRead values. Strictly omits empty fields,
 * preserves Large SMT vs. Small SMT separation, and retains historical labels.
 */
export function buildStructuredSummaryRows(
  read?: DailyBiasRead | null,
  config?: DailyBiasConfig | null,
): StructuredSummaryRow[] {
  if (!read) return [];
  const cfg = resolveDailyBiasConfig(config);
  const fields = cfg.summaryFields ?? defaultSummaryFields();

  const valuesById = new Map<string, string>();

  if (read.dailyBias?.label) valuesById.set("daily_bias", read.dailyBias.label);
  if (read.marketPhase?.label) {
    valuesById.set(
      "market_phase",
      read.marketPhaseContext?.label
        ? `${read.marketPhase.label} · ${read.marketPhaseContext.label}`
        : read.marketPhase.label,
    );
  }

  const largeVal = formatLargeSmtValue(read.largeSmt);
  if (largeVal) valuesById.set("large_smt", largeVal);

  const smallVal = formatSmallSmtValue(read.smallSmt);
  if (smallVal) valuesById.set("small_smt", smallVal);

  if (read.liquiditySide || read.liquidity?.length) {
    const sidePrefix = read.liquiditySide === "bsl" ? "BSL" : read.liquiditySide === "ssl" ? "SSL" : null;
    const refs = (read.liquidity ?? [])
      .map((i) => (i.status?.label ? `${i.label} (${i.status.label})` : i.label))
      .join(", ");
    valuesById.set("liquidity", [sidePrefix, refs || null].filter(Boolean).join(" · "));
  }

  if (read.pdArrays?.length) {
    valuesById.set(
      "pd_arrays",
      read.pdArrays
        .map((p) => {
          const mods = [
            p.direction ? (p.direction === "bullish" ? "Bull" : "Bear") : null,
            p.state ? p.state.charAt(0).toUpperCase() + p.state.slice(1) : null,
            p.zone ? (p.zone === "premium" ? "Prem" : "Disc") : null,
            p.timeframeTier ? p.timeframeTier.toUpperCase() : null,
          ].filter(Boolean);
          return mods.length ? `${p.label} (${mods.join(" ")})` : p.label;
        })
        .join(", "),
    );
  }

  if (read.nyManipulation?.expectedDelivery?.label) {
    valuesById.set("expected_delivery", read.nyManipulation.expectedDelivery.label);
  }

  const manipVal = formatNyManipulationSummary(read.nyManipulation);
  if (manipVal) valuesById.set("ny_manipulation", manipVal);

  if (read.timeframes) {
    const tfParts = [
      read.timeframes.h4 ? `4H ${read.timeframes.h4.label}` : null,
      read.timeframes.h1 ? `1H ${read.timeframes.h1.label}` : null,
      read.timeframes.m15 ? `15M ${read.timeframes.m15.label}` : null,
    ].filter(Boolean);
    if (tfParts.length) valuesById.set("htf_timeframes", tfParts.join(" · "));
  }

  const structParts = [
    ...(read.structureTags ?? []).map((t) => t.label),
    read.dealingZone?.label ?? null,
  ].filter(Boolean) as string[];
  if (structParts.length) valuesById.set("market_structure", structParts.join(" · "));

  if (read.po3?.label) valuesById.set("po3", read.po3.label);

  if (read.sessionTags?.length) {
    valuesById.set("session_context", read.sessionTags.map((t) => t.label).join(", "));
  }

  if (read.firstPfvg) {
    const fpParts: string[] = [];
    if (read.firstPfvg.direction && read.firstPfvg.direction !== "none") {
      fpParts.push(read.firstPfvg.direction === "bullish" ? "Bullish" : "Bearish");
    } else if (read.firstPfvg.direction === "none") {
      fpParts.push("None");
    }
    if (read.firstPfvg.status) {
      fpParts.push(
        read.firstPfvg.status === "inverted" ? "Inverted" : read.firstPfvg.status === "respected" ? "Respected" : "Testing CE",
      );
    }
    if (read.firstPfvg.anchor) {
      fpParts.push(read.firstPfvg.anchor.label);
    }
    if (read.firstPfvg.gapTags?.length) {
      fpParts.push(read.firstPfvg.gapTags.map((g) => g.label).join(", "));
    }
    if (fpParts.length) valuesById.set("first_pfvg", fpParts.join(" · "));
  }

  if (read.delivery) {
    const dParts = [
      read.delivery.drawOnLiquidity?.trim() || null,
      read.delivery.primaryTarget?.trim() ? `Target: ${read.delivery.primaryTarget.trim()}` : null,
      read.delivery.invalidation?.trim() ? `Inv: ${read.delivery.invalidation.trim()}` : null,
    ].filter(Boolean);
    if (dParts.length) valuesById.set("delivery", dParts.join(" · "));
  }

  if (read.custom) {
    for (const [catId, entry] of Object.entries(read.custom)) {
      const formatted = formatCustomCategorySummary(entry);
      if (formatted) valuesById.set(catId, formatted);
    }
  }

  const rows: StructuredSummaryRow[] = [];
  const emitted = new Set<string>();

  for (const f of fields) {
    if (!f.enabled) continue;
    const val = valuesById.get(f.id);
    if (!val) continue;
    rows.push({ id: f.id, label: f.label, value: val });
    emitted.add(f.id);
  }

  // Preserve historical custom categories even if deleted from current config
  if (read.custom) {
    for (const [catId, entry] of Object.entries(read.custom)) {
      if (emitted.has(catId)) continue;
      const val = valuesById.get(catId);
      if (!val) continue;
      rows.push({ id: catId, label: entry.categoryLabel, value: val });
    }
  }

  return rows;
}

/** Map structured Daily Bias into TradePlan.bias so Plan vs. Trade direction checks work automatically. */
export function inferPlanBiasFromDailyBias(read?: DailyBiasRead | null): "long" | "short" | "either" {
  const id = read?.dailyBias?.id?.toLowerCase();
  const label = read?.dailyBias?.label?.toLowerCase() ?? "";
  if (id === "bullish" || label.includes("bull")) return "long";
  if (id === "bearish" || label.includes("bear")) return "short";
  return "either";
}

/* ------------------------ Conditional Architecture Helpers ------------------------ */

const SSL_IDS = new Set(["ssl", "pdl", "pwl", "eql", "asian_low", "london_low", "ny_low", "session_low", "prev_day_low", "prev_week_low"]);
const BSL_IDS = new Set(["bsl", "pdh", "pwh", "eqh", "asian_high", "london_high", "ny_high", "session_high", "prev_day_high", "prev_week_high"]);
const PARENT_LIQ_IDS = new Set(["ssl", "bsl"]);

/**
 * Classify a liquidity reference option into sell-side ("ssl"), buy-side ("bsl"), or structural/neutral ("neutral").
 */
export function classifyLiquidityOptionSide(idOrLabel: string, label?: string): "ssl" | "bsl" | "neutral" {
  const id = idOrLabel.trim().toLowerCase();
  const text = `${id} ${(label ?? "").toLowerCase()}`;
  if (SSL_IDS.has(id)) return "ssl";
  if (BSL_IDS.has(id)) return "bsl";
  if (/\b(low|lows|pdl|pwl|eql|ssl|sell[- ]?side)\b/.test(text)) return "ssl";
  if (/\b(high|highs|pdh|pwh|eqh|bsl|buy[- ]?side)\b/.test(text)) return "bsl";
  return "neutral";
}

/**
 * Filter liquidity reference options strictly to the active BSL or SSL side.
 * Excludes bare "bsl"/"ssl" parent toggles since the primary segmented control handles side selection.
 */
export function filterLiquidityOptionsForSide(
  options: DailyBiasOption[],
  side: LiquiditySide,
): DailyBiasOption[] {
  return options.filter((o) => {
    if (!o.enabled) return false;
    if (PARENT_LIQ_IDS.has(o.id.toLowerCase())) return false;
    return classifyLiquidityOptionSide(o.id, o.label) === side;
  });
}

/**
 * Filter neutral/structural liquidity options (Internal, External, Inducement, Engineering).
 */
export function filterNeutralLiquidityOptions(options: DailyBiasOption[]): DailyBiasOption[] {
  return options.filter((o) => {
    if (!o.enabled) return false;
    if (PARENT_LIQ_IDS.has(o.id.toLowerCase())) return false;
    return classifyLiquidityOptionSide(o.id, o.label) === "neutral";
  });
}

/**
 * Infer LiquiditySide from either the explicit `liquiditySide` field or legacy `liquidity[]` entries.
 */
export function inferLiquiditySide(read?: DailyBiasRead | null): LiquiditySide | null {
  if (!read) return null;
  if (read.liquiditySide === "bsl" || read.liquiditySide === "ssl") return read.liquiditySide;
  const items = read.liquidity ?? [];
  for (const item of items) {
    const id = item.id.toLowerCase();
    if (id === "ssl") return "ssl";
    if (id === "bsl") return "bsl";
  }
  let sslCount = 0;
  let bslCount = 0;
  for (const item of items) {
    const side = classifyLiquidityOptionSide(item.id, item.label);
    if (side === "ssl") sslCount++;
    else if (side === "bsl") bslCount++;
  }
  if (sslCount > 0 && bslCount === 0) return "ssl";
  if (bslCount > 0 && sslCount === 0) return "bsl";
  return null;
}

/**
 * Switch primary liquidity side (SSL <-> BSL or clear).
 * Immediately removes any incompatible opposite-side reference levels while retaining compatible ones.
 */
export function switchLiquiditySide(
  current: DailyBiasRead,
  nextSide: LiquiditySide | null,
): Partial<DailyBiasRead> {
  if (!nextSide) {
    return { liquiditySide: null, liquidity: [] };
  }
  const opposite: LiquiditySide = nextSide === "ssl" ? "bsl" : "ssl";
  const retained = (current.liquidity ?? []).filter((item) => {
    const id = item.id.toLowerCase();
    if (PARENT_LIQ_IDS.has(id)) return false;
    return classifyLiquidityOptionSide(item.id, item.label) !== opposite;
  });
  return {
    liquiditySide: nextSide,
    liquidity: retained,
  };
}

/** Parse a pair label like "NQ / ES" or "ES/YM" into its two instrument tickers. */
export function parseSmtPairInstruments(pairLabel?: string | null): [string, string] | null {
  if (!pairLabel) return null;
  const parts = pairLabel
    .split(/[/|,-]+|\bvs\.?\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return [parts[0]!, parts[1]!];
  return null;
}

/**
 * Transition Large SMT direction cleanly:
 * - "none" or null clears all divergence details so stale data is never retained.
 * - "developing" clears confirmed status and keeps/pre-fills timeframe & pair from learned defaults.
 * - "bullish"/"bearish" clears developingStatus and transparently applies learned timeframe & pair if unset.
 */
export function applyLargeSmtDirectionChange(
  prev: LargeSmtRead | undefined,
  nextDir: SmtDirection | null,
  defaults?: DailyBiasLearnedDefaults | null,
  explicitPair?: LabeledValue | null,
): LargeSmtRead {
  if (!nextDir || nextDir === "none") {
    return {
      direction: nextDir,
      timeframe: null,
      pair: null,
      customPair: undefined,
      leaderInstrument: undefined,
      laggardInstrument: undefined,
      status: null,
      developingStatus: null,
      note: undefined,
    };
  }
  const preferredPair = prev?.pair ?? defaults?.largeSmtPair ?? explicitPair ?? null;
  const preferredTf = prev?.timeframe ?? defaults?.largeSmtTimeframe ?? null;
  if (nextDir === "developing") {
    return {
      ...prev,
      direction: "developing",
      timeframe: preferredTf,
      pair: preferredPair,
      status: null,
      developingStatus: prev?.developingStatus ?? null,
    };
  }
  return {
    ...prev,
    direction: nextDir,
    timeframe: preferredTf,
    pair: preferredPair,
    developingStatus: null,
  };
}

/**
 * Transition Small SMT direction cleanly:
 * - "none" or null clears all LTF divergence details so stale data is never retained.
 * - "bullish"/"bearish"/"developing" transparently applies learned pair & body/wick default if unset.
 */
export function applySmallSmtDirectionChange(
  prev: SmallSmtRead | undefined,
  nextDir: SmtDirection | null,
  defaults?: DailyBiasLearnedDefaults | null,
  explicitPair?: LabeledValue | null,
): SmallSmtRead {
  if (!nextDir || nextDir === "none") {
    return {
      direction: nextDir,
      timeframe: "1M",
      smtType: null,
      pair: null,
      customPair: undefined,
      leaderInstrument: undefined,
      laggardInstrument: undefined,
      sweptLiquidity: undefined,
      afterSweep: null,
      displacementFollowed: null,
      outcome: null,
      developingStatus: null,
      note: undefined,
    };
  }
  const preferredPair = prev?.pair ?? defaults?.smallSmtPair ?? defaults?.largeSmtPair ?? explicitPair ?? null;
  const preferredType = prev?.smtType ?? defaults?.smallSmtType ?? null;
  if (nextDir === "developing") {
    return {
      ...prev,
      direction: "developing",
      timeframe: "1M",
      pair: preferredPair,
      smtType: preferredType,
      outcome: null,
      developingStatus: prev?.developingStatus ?? null,
    };
  }
  return {
    ...prev,
    direction: nextDir,
    timeframe: "1M",
    pair: preferredPair,
    smtType: preferredType,
    developingStatus: null,
  };
}

/**
 * Update an SMT pair and clear leader/laggard instruments if they no longer belong to the newly chosen pair.
 */
export function applySmtPairChange<
  T extends {
    pair?: LabeledValue | null;
    customPair?: string;
    leaderInstrument?: string;
    laggardInstrument?: string;
  },
>(prev: T, nextPair: LabeledValue | null, customPair?: string): T {
  const effectiveLabel = customPair?.trim() || nextPair?.label || "";
  const instruments = parseSmtPairInstruments(effectiveLabel);
  const validSet = new Set((instruments ?? []).map((s) => s.toUpperCase()));
  const leaderValid = prev.leaderInstrument ? validSet.has(prev.leaderInstrument.toUpperCase()) : false;
  const laggardValid = prev.laggardInstrument ? validSet.has(prev.laggardInstrument.toUpperCase()) : false;
  return {
    ...prev,
    pair: nextPair,
    customPair: customPair !== undefined ? customPair : nextPair ? "" : prev.customPair,
    leaderInstrument: leaderValid ? prev.leaderInstrument : undefined,
    laggardInstrument: laggardValid ? prev.laggardInstrument : undefined,
  };
}

/* ------------------------ Market Phase Contextual Options ------------------------ */

export const MARKET_PHASE_CONTEXT_OPTIONS: Record<string, LabeledValue[]> = {
  retracement: [
    { id: "into_disc_prem", label: "Into Discount / Premium" },
    { id: "into_fvg_ob", label: "Into FVG / OB" },
    { id: "mid_range", label: "Mid-range (50%)" },
    { id: "deep_pullback", label: "Deep retracement" },
  ],
  expansion: [
    { id: "with_htf_draw", label: "With HTF draw" },
    { id: "range_breakout", label: "Breakout from range" },
    { id: "post_sweep_impulse", label: "Post-sweep impulse" },
    { id: "clean_displacement", label: "Clean displacement" },
  ],
  consolidation: [
    { id: "pre_session_range", label: "Pre-session range" },
    { id: "inside_prior_range", label: "Inside prior range" },
    { id: "awaiting_catalyst", label: "Awaiting news / catalyst" },
    { id: "building_liquidity", label: "Building liquidity" },
  ],
  reversal: [
    { id: "after_sweep", label: "After liquidity sweep" },
    { id: "smt_backed", label: "SMT-backed reversal" },
    { id: "htf_rejection", label: "HTF level rejection" },
    { id: "cisd_mss_shift", label: "CISD / MSS shift" },
  ],
  accumulation: [
    { id: "range_low_sweep", label: "Range low sweep" },
    { id: "holding_discount", label: "Holding discount" },
    { id: "building_orders", label: "Building orders" },
  ],
  distribution: [
    { id: "range_high_sweep", label: "Range high sweep" },
    { id: "holding_premium", label: "Holding premium" },
    { id: "unloading_bsl", label: "Unloading into BSL" },
  ],
  reaccumulation: [
    { id: "mid_trend_pause", label: "Mid-trend pause" },
    { id: "internal_sweep", label: "Internal low sweep" },
    { id: "continuing_higher", label: "Continuing higher" },
  ],
  redistribution: [
    { id: "mid_trend_pause", label: "Mid-trend pause" },
    { id: "internal_sweep", label: "Internal high sweep" },
    { id: "continuing_lower", label: "Continuing lower" },
  ],
};

/** Switch Market Phase and clear incompatible phase-specific context. */
export function switchMarketPhase(
  current: DailyBiasRead,
  nextPhase: LabeledValue | null,
): Partial<DailyBiasRead> {
  if (!nextPhase) {
    return { marketPhase: null, marketPhaseContext: null };
  }
  const same = current.marketPhase?.id === nextPhase.id;
  return {
    marketPhase: nextPhase,
    marketPhaseContext: same ? current.marketPhaseContext ?? null : null,
  };
}

/* ------------------------ Intelligent Learned Defaults Engine ------------------------ */

function pickTopCounted(
  counts: Record<string, { label: string; n: number }> | undefined,
  fallback?: LabeledValue | null,
): LabeledValue | null {
  if (!counts) return fallback ?? null;
  let bestId: string | null = null;
  let bestLabel = "";
  let bestN = 0;
  for (const [id, entry] of Object.entries(counts)) {
    if (entry.n > bestN) {
      bestN = entry.n;
      bestId = id;
      bestLabel = entry.label;
    }
  }
  return bestId ? { id: bestId, label: bestLabel } : fallback ?? null;
}

/**
 * Update learned defaults strictly from a CONFIRMED DailyBiasRead (called when saving a plan/trade).
 * Never mutates explicit user preferences (`defaultSmtPairId`); stores frequency-weighted learned
 * defaults separately under `config.learnedDefaults`.
 */
export function recordConfirmedBiasLearning(
  config: DailyBiasConfig,
  read?: DailyBiasRead | null,
  now = Date.now(),
): DailyBiasConfig {
  if (!read) return config;
  const prev = config.learnedDefaults;
  const counts: DailyBiasLearnedCounts = {
    largeSmtPair: { ...(prev?.counts?.largeSmtPair ?? {}) },
    largeSmtTimeframe: { ...(prev?.counts?.largeSmtTimeframe ?? {}) },
    smallSmtPair: { ...(prev?.counts?.smallSmtPair ?? {}) },
    smallSmtType: { ...(prev?.counts?.smallSmtType ?? {}) },
  };

  let changed = false;

  if (read.largeSmt?.direction && read.largeSmt.direction !== "none") {
    if (read.largeSmt.pair?.id) {
      const id = read.largeSmt.pair.id;
      const cur = counts.largeSmtPair![id];
      counts.largeSmtPair![id] = { label: read.largeSmt.pair.label, n: (cur?.n ?? 0) + 1 };
      changed = true;
    }
    if (read.largeSmt.timeframe?.id) {
      const id = read.largeSmt.timeframe.id;
      const cur = counts.largeSmtTimeframe![id];
      counts.largeSmtTimeframe![id] = { label: read.largeSmt.timeframe.label, n: (cur?.n ?? 0) + 1 };
      changed = true;
    }
  }

  if (read.smallSmt?.direction && read.smallSmt.direction !== "none") {
    if (read.smallSmt.pair?.id) {
      const id = read.smallSmt.pair.id;
      const cur = counts.smallSmtPair![id];
      counts.smallSmtPair![id] = { label: read.smallSmt.pair.label, n: (cur?.n ?? 0) + 1 };
      changed = true;
    }
    if (read.smallSmt.smtType) {
      const t = read.smallSmt.smtType;
      counts.smallSmtType![t] = (counts.smallSmtType![t] ?? 0) + 1;
      changed = true;
    }
  }

  if (!changed) return config;

  const topSmallType = (() => {
    const body = counts.smallSmtType?.body ?? 0;
    const wick = counts.smallSmtType?.wick ?? 0;
    if (body === 0 && wick === 0) return prev?.smallSmtType ?? null;
    return body >= wick ? ("body" as const) : ("wick" as const);
  })();

  const nextLearned: DailyBiasLearnedDefaults = {
    largeSmtPair: pickTopCounted(counts.largeSmtPair, prev?.largeSmtPair),
    largeSmtTimeframe: pickTopCounted(counts.largeSmtTimeframe, prev?.largeSmtTimeframe),
    smallSmtPair: pickTopCounted(counts.smallSmtPair, prev?.smallSmtPair),
    smallSmtType: topSmallType,
    counts,
    updatedAt: now,
  };

  return {
    ...config,
    learnedDefaults: nextLearned,
    updatedAt: now,
  };
}

/**
 * Resolve effective transparent defaults for the UI by combining:
 * 1. Explicit user preference (`config.defaultSmtPairId`)
 * 2. Persisted learned defaults (`config.learnedDefaults`)
 * 3. Historical confirmed plans (if `learnedDefaults` hasn't been populated yet)
 */
export function resolveEffectiveLearnedDefaults(
  config: DailyBiasConfig,
  historicalReads?: Array<DailyBiasRead | null | undefined>,
): DailyBiasLearnedDefaults {
  const explicitPairOpt = config.defaultSmtPairId
    ? config.smtPairs.find((p) => p.id === config.defaultSmtPairId && p.enabled)
    : null;
  const explicitPair = explicitPairOpt ? { id: explicitPairOpt.id, label: explicitPairOpt.label } : null;

  let workingConfig = config;
  if (!config.learnedDefaults && historicalReads?.length) {
    for (const r of historicalReads) {
      if (r) workingConfig = recordConfirmedBiasLearning(workingConfig, r, 0);
    }
  }
  const learned = workingConfig.learnedDefaults;
  return {
    largeSmtPair: explicitPair ?? learned?.largeSmtPair ?? null,
    largeSmtTimeframe: learned?.largeSmtTimeframe ?? null,
    smallSmtPair: explicitPair ?? learned?.smallSmtPair ?? learned?.largeSmtPair ?? null,
    smallSmtType: learned?.smallSmtType ?? null,
    counts: learned?.counts,
    updatedAt: learned?.updatedAt ?? 0,
  };
}

/* ------------------------ Phase 1 & 2: Completion & Compact Chip Summaries ------------------------ */

function compactPairLabel(pair?: string | null): string | null {
  if (!pair?.trim()) return null;
  return pair.trim().replace(/\s*\/\s*/g, "/");
}

/**
 * Compact collapsed-pill summary for Large SMT, e.g.:
 * "Bullish · Daily Copy · NQ/ES" or "No SMT"
 */
export function formatLargeSmtChip(smt?: LargeSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "No SMT";
  const parts: string[] = [SMT_DIR_LABEL[smt.direction]];
  if (smt.timeframe?.label) parts.push(smt.timeframe.label);
  const pair = compactPairLabel(smt.customPair?.trim() || smt.pair?.label);
  if (pair) parts.push(pair);
  return parts.join(" · ");
}

/**
 * Compact collapsed-pill summary for Small SMT (1M), e.g.:
 * "Bullish · 1M · Body · NQ/ES" or "No SMT"
 */
export function formatSmallSmtChip(smt?: SmallSmtRead | null): string | null {
  if (!smt?.direction) return null;
  if (smt.direction === "none") return "No SMT";
  const parts: string[] = [SMT_DIR_LABEL[smt.direction], "1M"];
  if (smt.smtType === "body") parts.push("Body");
  else if (smt.smtType === "wick") parts.push("Wick");
  const pair = compactPairLabel(smt.customPair?.trim() || smt.pair?.label);
  if (pair) parts.push(pair);
  return parts.join(" · ");
}

/**
 * Compact collapsed-pill summary for PD Array, e.g.:
 * "FVG · Bullish · Fresh" (single) or "FVG, OB" (multiple)
 */
export function formatPdArraysChip(items?: PdArraySelection[]): string | null {
  if (!items?.length) return null;
  if (items.length === 1) {
    const item = items[0]!;
    const parts: string[] = [item.label];
    if (item.direction) parts.push(item.direction === "bullish" ? "Bullish" : "Bearish");
    if (item.state) parts.push(item.state.charAt(0).toUpperCase() + item.state.slice(1));
    return parts.join(" · ");
  }
  const labels = items.slice(0, 2).map((i) => i.label);
  return items.length > 2 ? `${labels.join(", ")} +${items.length - 2}` : labels.join(", ");
}

/**
 * Determine whether a contextual Plan category has all of its required selections filled.
 * Optional modifiers (e.g., Market Phase context, PD Array HTF/LTF & Premium/Discount,
 * Small SMT afterSweep/displacement/outcome, Execution State note) never block completion.
 */
export function isQuickCategoryComplete(
  categoryKey: string,
  read?: DailyBiasRead | null,
  executionState?: string | null,
): boolean {
  if (categoryKey === "execution_state") {
    return Boolean(executionState?.trim());
  }
  if (!read) return false;

  switch (categoryKey) {
    case "htf_bias":
      return Boolean(read.dailyBias);

    case "market_phase":
      return Boolean(read.marketPhase);

    case "large_smt": {
      const smt = read.largeSmt;
      if (!smt?.direction) return false;
      if (smt.direction === "none") return true;
      const effectivePair = smt.customPair?.trim() || (smt.pair && smt.pair.id !== "__custom__" ? smt.pair.label : "");
      if (!smt.timeframe || !effectivePair) return false;
      if (smt.direction === "developing") return true;
      const instruments = parseSmtPairInstruments(effectivePair);
      if (instruments && !smt.leaderInstrument) return false;
      return Boolean(smt.status);
    }

    case "small_smt": {
      const smt = read.smallSmt;
      if (!smt?.direction) return false;
      if (smt.direction === "none") return true;
      const effectivePair = smt.customPair?.trim() || (smt.pair && smt.pair.id !== "__custom__" ? smt.pair.label : "");
      if (!effectivePair) return false;
      if (smt.direction === "developing") return true;
      return Boolean(smt.smtType);
    }

    case "liquidity": {
      const side = inferLiquiditySide(read);
      if (!side) return false;
      const items = read.liquidity ?? [];
      if (items.length === 0) return false;
      return items.every((item) => Boolean(item.status));
    }

    case "pd_arrays": {
      const items = read.pdArrays ?? [];
      if (items.length === 0) return false;
      return items.every((item) => Boolean(item.direction) && Boolean(item.state));
    }

    case "ny_manipulation":
      return Boolean(read.nyManipulation?.expectedDirection);

    default: {
      const custom = read.custom?.[categoryKey];
      if (!custom) return false;
      return Boolean(
        (custom.values && custom.values.length > 0) ||
          custom.text?.trim() ||
          (custom.groupValues && Object.values(custom.groupValues).some((g) => g.selections.length > 0)),
      );
    }
  }
}

/**
 * Determine whether the Plan section has captured all required contextual categories
 * and is ready to automatically transition into Compact Summary Mode.
 */
export function isPlanReadyForSummary(
  read: DailyBiasRead | null | undefined,
  requiredCategoryKeys: string[],
  executionState?: string | null,
): boolean {
  if (!read?.dailyBias) return false;
  if (requiredCategoryKeys.length === 0) return false;
  return requiredCategoryKeys.every((key) => isQuickCategoryComplete(key, read, executionState));
}

/* ------------------------ Schema v2 Custom Groups, History Safety & Yesterday Quick-Apply ------------------------ */

/** Flatten structured group selections into self-describing LabeledValue snapshots for backward compatibility. */
export function flattenCustomGroupValues(
  groupValues?: Record<string, DailyBiasCustomGroupRead>,
): LabeledValue[] {
  if (!groupValues) return [];
  const out: LabeledValue[] = [];
  for (const group of Object.values(groupValues)) {
    for (const sel of group.selections) {
      out.push({
        id: sel.id,
        label: sel.state?.label ? `${sel.label} (${sel.state.label})` : sel.label,
      });
    }
  }
  return out;
}

/** Concise one-line summary for a custom category (supports sub-part groups, flat values, or text). */
export function formatCustomCategorySummary(
  entry?: DailyBiasCustomCategoryRead | null,
  maxItems = 3,
): string | null {
  if (!entry) return null;
  if (entry.groupValues) {
    const parts: string[] = [];
    for (const group of Object.values(entry.groupValues)) {
      for (const sel of group.selections) {
        parts.push(sel.state?.label ? `${sel.label} · ${sel.state.label}` : sel.label);
      }
    }
    if (parts.length > 0) {
      return parts.length > maxItems
        ? `${parts.slice(0, maxItems).join(" · ")} +${parts.length - maxItems}`
        : parts.join(" · ");
    }
  }
  if (entry.values?.length) {
    const labels = entry.values.map((v) => v.label);
    return labels.length > maxItems
      ? `${labels.slice(0, maxItems).join(" · ")} +${labels.length - maxItems}`
      : labels.join(" · ");
  }
  return entry.text?.trim() || null;
}

/** Count how many saved historical plans reference a given category id (for non-destructive delete warnings). */
export function countCategoryHistoryUsage(
  categoryId: string,
  historicalReads?: Array<DailyBiasRead | null | undefined>,
): number {
  if (!historicalReads?.length) return 0;
  let count = 0;
  for (const r of historicalReads) {
    if (!r) continue;
    if (categoryId === "htf_bias" && r.dailyBias) count++;
    else if (categoryId === "market_phase" && r.marketPhase) count++;
    else if (categoryId === "large_smt" && r.largeSmt?.direction) count++;
    else if (categoryId === "small_smt" && r.smallSmt?.direction) count++;
    else if (categoryId === "smt" && (r.largeSmt?.direction || r.smallSmt?.direction)) count++;
    else if (categoryId === "liquidity" && (r.liquiditySide || (r.liquidity && r.liquidity.length > 0))) count++;
    else if (categoryId === "pd_arrays" && r.pdArrays && r.pdArrays.length > 0) count++;
    else if (categoryId === "ny_manipulation" && r.nyManipulation?.expectedDirection) count++;
    else if (categoryId === "htf_timeframes" && r.timeframes && (r.timeframes.h4 || r.timeframes.h1 || r.timeframes.m15)) count++;
    else if (categoryId === "market_structure" && ((r.structureTags && r.structureTags.length > 0) || r.dealingZone)) count++;
    else if (categoryId === "po3" && r.po3) count++;
    else if (categoryId === "session_context" && r.sessionTags && r.sessionTags.length > 0) count++;
    else if (categoryId === "first_pfvg" && r.firstPfvg?.direction) count++;
    else if (categoryId === "delivery" && r.delivery && Object.values(r.delivery).some((v) => typeof v === "string" && v.trim())) count++;
    else {
      const custom = r.custom?.[categoryId];
      if (
        custom &&
        ((custom.values && custom.values.length > 0) ||
          Boolean(custom.text?.trim()) ||
          Boolean(custom.groupValues && Object.values(custom.groupValues).some((g) => g.selections.length > 0)))
      ) {
        count++;
      }
    }
  }
  return count;
}

/** Count how many saved historical plans reference a given option id within a category. */
export function countOptionHistoryUsage(
  categoryId: string,
  optionId: string,
  historicalReads?: Array<DailyBiasRead | null | undefined>,
): number {
  if (!historicalReads?.length) return 0;
  let count = 0;
  for (const r of historicalReads) {
    if (!r) continue;
    let matched = false;
    if (categoryId === "htf_bias" && r.dailyBias?.id === optionId) matched = true;
    else if (categoryId === "market_phase" && r.marketPhase?.id === optionId) matched = true;
    else if (categoryId === "liquidity" && r.liquidity?.some((x) => x.id === optionId)) matched = true;
    else if (categoryId === "pd_arrays" && r.pdArrays?.some((x) => x.id === optionId)) matched = true;
    else if (categoryId === "ny_manipulation" && r.nyManipulation?.expectedDirection?.id === optionId) matched = true;
    else if (categoryId === "market_structure" && r.structureTags?.some((x) => x.id === optionId)) matched = true;
    else if (categoryId === "po3" && r.po3?.id === optionId) matched = true;
    else if (categoryId === "session_context" && r.sessionTags?.some((x) => x.id === optionId)) matched = true;
    else if (categoryId === "first_pfvg" && r.firstPfvg?.gapTags?.some((x) => x.id === optionId)) matched = true;
    else {
      const custom = r.custom?.[categoryId];
      if (custom?.values?.some((v) => v.id === optionId)) matched = true;
      if (
        !matched &&
        custom?.groupValues &&
        Object.values(custom.groupValues).some((g) => g.selections.some((s) => s.id === optionId))
      ) {
        matched = true;
      }
    }
    if (matched) count++;
  }
  return count;
}

/** Return the most recent non-empty historical DailyBiasRead for the "Same as yesterday" quick action. */
export function getLastUsedDailyBiasRead(
  historicalReads?: Array<DailyBiasRead | null | undefined>,
): DailyBiasRead | null {
  if (!historicalReads?.length) return null;
  for (const r of historicalReads) {
    if (r && hasDailyBiasContent(r)) return r;
  }
  return null;
}

/** Clone and apply a previous session's DailyBiasRead into the current draft without mutating history. */
export function applyLastUsedDailyBias(lastRead: DailyBiasRead): DailyBiasRead {
  return JSON.parse(JSON.stringify(lastRead)) as DailyBiasRead;
}

/* ------------------------ Pass 3: Unified Category & Inline Option Helpers ------------------------ */

function makeStableId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Parse comma- or newline-separated option labels into a clean, deduplicated list. */
export function parseQuickOptionsText(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function defaultStateOptions(): DailyBiasOption[] {
  return [
    { id: makeStableId("st"), label: "Swept", enabled: true, color: "emerald" },
    { id: makeStableId("st"), label: "Unswept", enabled: true, color: "slate" },
    { id: makeStableId("st"), label: "Developing", enabled: true, color: "amber" },
  ];
}

export interface QuickCreateCategoryInput {
  label: string;
  icon?: DailyBiasIconId;
  accentColor?: DailyBiasAccentId;
  tier: DailyBiasTier;
  select: "single" | "multi";
  options?: string[];
  optionsText?: string;
  enableStates?: boolean;
  now?: number;
}

/**
 * Create a new custom category in one fast step (e.g. "RTH ORG" with comma/Enter options
 * and optional per-option state group). Returns the updated config and created category.
 */
export function createQuickCategory(
  config: DailyBiasConfig,
  input: QuickCreateCategoryInput,
): { config: DailyBiasConfig; category: DailyBiasCategoryConfig } {
  const resolved = resolveDailyBiasConfig(config);
  const now = input.now ?? Date.now();
  const label = input.label.trim();
  const rawList = input.options?.length
    ? input.options.map((s) => s.trim()).filter(Boolean)
    : parseQuickOptionsText(input.optionsText ?? "");
  const deduped = parseQuickOptionsText(rawList.join(","));

  const options: DailyBiasOption[] = deduped.map((optLabel) => ({
    id: makeStableId("opt"),
    label: optLabel,
    enabled: true,
    builtIn: false,
  }));

  const groupId = makeStableId("grp");
  const category: DailyBiasCategoryConfig = {
    id: makeStableId("cat"),
    label,
    icon: input.icon ?? "spark",
    accentColor: input.accentColor ?? "gold",
    tier: input.tier,
    order: resolved.categories.length,
    builtIn: false,
    kind: input.select,
    showInSummary: true,
    groups: [
      {
        id: groupId,
        name: "Options",
        select: input.select,
        options,
        ...(input.enableStates ? { stateOptions: defaultStateOptions() } : {}),
      },
    ],
  };

  const nextCategories = [...resolved.categories, category].map((c, idx) => ({ ...c, order: idx }));
  const nextSummary = [
    ...(resolved.summaryFields ?? defaultSummaryFields()),
    {
      id: category.id,
      label: category.label,
      enabled: true,
      order: (resolved.summaryFields ?? defaultSummaryFields()).length,
    },
  ];

  return {
    category,
    config: {
      ...resolved,
      categories: nextCategories,
      summaryFields: nextSummary,
      schemaVersion: 2,
      updatedAt: now,
    },
  };
}

/**
 * Move any category between Quick, More, and Hidden placements, optionally inserting
 * before a target category ID (for drag-and-drop across or within tile grids).
 */
export function moveCategoryPlacement(
  config: DailyBiasConfig,
  categoryId: string,
  nextTier: DailyBiasTier,
  targetCategoryId?: string | null,
  now = Date.now(),
): DailyBiasConfig {
  const resolved = resolveDailyBiasConfig(config);
  const moving = resolved.categories.find((c) => c.id === categoryId);
  if (!moving) return resolved;

  const updatedMoving: DailyBiasCategoryConfig = { ...moving, tier: nextTier };
  const without = resolved.categories.filter((c) => c.id !== categoryId);

  let insertIdx = without.length;
  if (targetCategoryId && targetCategoryId !== categoryId) {
    const targetIdx = without.findIndex((c) => c.id === targetCategoryId);
    if (targetIdx >= 0) insertIdx = targetIdx;
  } else {
    let lastInTier = -1;
    for (let i = 0; i < without.length; i++) {
      if (without[i]!.tier === nextTier) lastInTier = i;
    }
    if (lastInTier >= 0) insertIdx = lastInTier + 1;
  }

  const reordered = [...without.slice(0, insertIdx), updatedMoving, ...without.slice(insertIdx)].map((c, i) => ({
    ...c,
    order: i,
  }));

  return {
    ...resolved,
    categories: reordered,
    schemaVersion: 2,
    updatedAt: now,
  };
}

/**
 * Delete a category from config while keeping historical entries readable via label snapshots.
 * Never deletes the primary `htf_bias` category. Built-in deletions are tracked in `deletedCategoryIds`
 * so Reset to defaults restores them cleanly.
 */
export function deleteCategoryFromConfig(
  config: DailyBiasConfig,
  categoryId: string,
  now = Date.now(),
): DailyBiasConfig {
  if (categoryId === "htf_bias") return config;
  const resolved = resolveDailyBiasConfig(config);
  const target = resolved.categories.find((c) => c.id === categoryId);
  if (!target) return resolved;

  const nextDeleted = target.builtIn
    ? [...new Set([...(resolved.deletedCategoryIds ?? []), target.id])]
    : resolved.deletedCategoryIds;

  return {
    ...resolved,
    categories: resolved.categories.filter((c) => c.id !== categoryId).map((c, i) => ({ ...c, order: i })),
    ...(nextDeleted?.length ? { deletedCategoryIds: nextDeleted } : {}),
    schemaVersion: 2,
    updatedAt: now,
  };
}

export type ConfigOptionListTarget =
  | { kind: "category"; categoryId: string; groupId?: string }
  | {
      kind: "configList";
      field:
        | "largeSmtTimeframes"
        | "smtPairs"
        | "firstPfvgAnchors"
        | "manipulationTargets"
        | "manipulationStatuses"
        | "liquidityStatuses";
    };

function normalizeCustomGroups(cat: DailyBiasCategoryConfig): DailyBiasOptionGroup[] {
  if (cat.groups && cat.groups.length > 0) return cat.groups;
  return [
    {
      id: `${cat.id}_default`,
      name: "Options",
      select: cat.kind === "single" ? "single" : "multi",
      options: cat.options ?? [],
    },
  ];
}

function mapTargetOptions(
  config: DailyBiasConfig,
  target: ConfigOptionListTarget,
  updater: (opts: DailyBiasOption[]) => DailyBiasOption[],
  now = Date.now(),
): DailyBiasConfig {
  const resolved = resolveDailyBiasConfig(config);
  if (target.kind === "configList") {
    const nextList = updater(resolved[target.field] ?? []);
    return {
      ...resolved,
      [target.field]: nextList,
      schemaVersion: 2,
      updatedAt: now,
    };
  }

  const nextCategories = resolved.categories.map((cat) => {
    if (cat.id !== target.categoryId) return cat;
    if (!cat.builtIn) {
      const groups = normalizeCustomGroups(cat);
      const targetGroupId = target.groupId ?? groups[0]!.id;
      const nextGroups = groups.map((g) => (g.id === targetGroupId ? { ...g, options: updater(g.options) } : g));
      return { ...cat, groups: nextGroups };
    }
    return { ...cat, options: updater(cat.options ?? []) };
  });

  return {
    ...resolved,
    categories: nextCategories,
    schemaVersion: 2,
    updatedAt: now,
  };
}

/** Add a new option inline to a category, custom sub-group, or config option list. */
export function addInlineOption(
  config: DailyBiasConfig,
  target: ConfigOptionListTarget,
  label: string,
  now = Date.now(),
): { config: DailyBiasConfig; option: DailyBiasOption | null; error?: string } {
  const clean = label.trim();
  if (!clean) return { config, option: null };
  if (target.kind === "configList" && target.field === "largeSmtTimeframes" && clean.toUpperCase() === "1M") {
    return { config, option: null, error: "1M is reserved exclusively for Small SMT." };
  }
  const option: DailyBiasOption = {
    id: makeStableId("opt"),
    label: clean,
    enabled: true,
    builtIn: false,
  };
  const nextConfig = mapTargetOptions(config, target, (opts) => [...opts, option], now);
  return { config: nextConfig, option };
}

/** Rename an existing option inline (clears shortLabel so the new name displays immediately). */
export function renameInlineOption(
  config: DailyBiasConfig,
  target: ConfigOptionListTarget,
  optionId: string,
  newLabel: string,
  now = Date.now(),
): DailyBiasConfig {
  const clean = newLabel.trim();
  if (!clean) return config;
  if (target.kind === "configList" && target.field === "largeSmtTimeframes" && clean.toUpperCase() === "1M") {
    return config;
  }
  return mapTargetOptions(
    config,
    target,
    (opts) => opts.map((o) => (o.id === optionId ? { ...o, label: clean, shortLabel: undefined } : o)),
    now,
  );
}

/** Delete an option inline (historical entries remain readable via their saved label snapshots). */
export function deleteInlineOption(
  config: DailyBiasConfig,
  target: ConfigOptionListTarget,
  optionId: string,
  now = Date.now(),
): DailyBiasConfig {
  return mapTargetOptions(config, target, (opts) => opts.filter((o) => o.id !== optionId), now);
}

/** Reorder options inline according to the provided ordered IDs (preserving any disabled/unlisted options). */
export function reorderInlineOptions(
  config: DailyBiasConfig,
  target: ConfigOptionListTarget,
  orderedIds: string[],
  now = Date.now(),
): DailyBiasConfig {
  return mapTargetOptions(
    config,
    target,
    (opts) => {
      const byId = new Map(opts.map((o) => [o.id, o]));
      const next: DailyBiasOption[] = [];
      for (const id of orderedIds) {
        const match = byId.get(id);
        if (match) {
          next.push(match);
          byId.delete(id);
        }
      }
      for (const rest of byId.values()) next.push(rest);
      return next;
    },
    now,
  );
}

/** Add a new sub-group to a custom category inline from its detail panel. */
export function addCategorySubGroup(
  config: DailyBiasConfig,
  categoryId: string,
  input: { name: string; select: "single" | "multi"; enableStates?: boolean },
  now = Date.now(),
): { config: DailyBiasConfig; group: DailyBiasOptionGroup | null } {
  const clean = input.name.trim();
  if (!clean) return { config, group: null };
  const resolved = resolveDailyBiasConfig(config);
  const group: DailyBiasOptionGroup = {
    id: makeStableId("grp"),
    name: clean,
    select: input.select,
    options: [],
    ...(input.enableStates ? { stateOptions: defaultStateOptions() } : {}),
  };
  const nextCategories = resolved.categories.map((cat) => {
    if (cat.id !== categoryId) return cat;
    const groups = normalizeCustomGroups(cat);
    return { ...cat, groups: [...groups, group] };
  });
  return {
    group,
    config: { ...resolved, categories: nextCategories, schemaVersion: 2, updatedAt: now },
  };
}

/** Update a sub-group's settings (name, select mode, or per-option state group) inline. */
export function updateCategorySubGroup(
  config: DailyBiasConfig,
  categoryId: string,
  groupId: string,
  patch: Partial<DailyBiasOptionGroup>,
  now = Date.now(),
): DailyBiasConfig {
  const resolved = resolveDailyBiasConfig(config);
  const nextCategories = resolved.categories.map((cat) => {
    if (cat.id !== categoryId) return cat;
    const groups = normalizeCustomGroups(cat);
    return {
      ...cat,
      groups: groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
    };
  });
  return { ...resolved, categories: nextCategories, schemaVersion: 2, updatedAt: now };
}

/** Delete a sub-group from a custom category inline. */
export function deleteCategorySubGroup(
  config: DailyBiasConfig,
  categoryId: string,
  groupId: string,
  now = Date.now(),
): DailyBiasConfig {
  const resolved = resolveDailyBiasConfig(config);
  const nextCategories = resolved.categories.map((cat) => {
    if (cat.id !== categoryId) return cat;
    const groups = normalizeCustomGroups(cat);
    return { ...cat, groups: groups.filter((g) => g.id !== groupId) };
  });
  return { ...resolved, categories: nextCategories, schemaVersion: 2, updatedAt: now };
}

export interface FilledProgressSummary {
  filled: number;
  total: number;
  quickFilled: number;
  quickTotal: number;
  moreFilled: number;
  moreTotal: number;
  quickUnfilled: number;
  moreUnfilled: number;
}

/** Compute unified filled counts across both Quick and More grids so collapsed More items are never silently skipped. */
export function computeFilledProgress(
  quickItems: Array<{ filled: boolean }>,
  moreItems: Array<{ filled: boolean }>,
): FilledProgressSummary {
  const quickTotal = quickItems.length;
  const quickFilled = quickItems.filter((t) => t.filled).length;
  const moreTotal = moreItems.length;
  const moreFilled = moreItems.filter((t) => t.filled).length;
  return {
    filled: quickFilled + moreFilled,
    total: quickTotal + moreTotal,
    quickFilled,
    quickTotal,
    moreFilled,
    moreTotal,
    quickUnfilled: quickTotal - quickFilled,
    moreUnfilled: moreTotal - moreFilled,
  };
}

/* ------------------------ Pass 4: Focus Mode & Keyboard Reorder Helpers ------------------------ */

/**
 * Find the next unfilled category after `currentKey` in rail order (Quick first, then More).
 * Scans forward from `currentKey`, wraps around to earlier unfilled items, and returns `null`
 * once all other categories are filled so Focus Mode returns cleanly to the overview.
 */
export function getNextUnfilledCategory(
  orderedItems: Array<{ key: string; filled: boolean }>,
  currentKey: string,
): string | null {
  if (orderedItems.length === 0) return null;
  const curIdx = orderedItems.findIndex((item) => item.key === currentKey);
  if (curIdx < 0) {
    return orderedItems.find((item) => !item.filled)?.key ?? null;
  }
  for (let offset = 1; offset < orderedItems.length; offset++) {
    const candidate = orderedItems[(curIdx + offset) % orderedItems.length]!;
    if (!candidate.filled) return candidate.key;
  }
  return null;
}

/**
 * Reorder a category earlier (-1) or later (+1) within its own placement tier (Quick vs More).
 * Used for keyboard-only tile reordering and the TileActionSheet menu.
 */
export function reorderCategoryInTier(
  config: DailyBiasConfig,
  categoryId: string,
  delta: -1 | 1,
  now = Date.now(),
): { config: DailyBiasConfig; moved: boolean; newIndex: number; tierCount: number } {
  const resolved = resolveDailyBiasConfig(config);
  const target = resolved.categories.find((c) => c.id === categoryId);
  if (!target || target.id === "htf_bias" || target.tier === "hidden") {
    return { config: resolved, moved: false, newIndex: -1, tierCount: 0 };
  }

  const bucketFor = (c: DailyBiasCategoryConfig) =>
    c.tier === "quick" ? "quick" : c.tier === "hidden" ? "hidden" : "more";
  const targetBucket = bucketFor(target);
  const tierItems = resolved.categories.filter((c) => c.id !== "htf_bias" && bucketFor(c) === targetBucket);
  const curIdx = tierItems.findIndex((c) => c.id === categoryId);
  const nextIdx = curIdx + delta;
  if (curIdx < 0 || nextIdx < 0 || nextIdx >= tierItems.length) {
    return { config: resolved, moved: false, newIndex: curIdx, tierCount: tierItems.length };
  }

  const swapWith = tierItems[nextIdx]!;
  const globalA = resolved.categories.findIndex((c) => c.id === target.id);
  const globalB = resolved.categories.findIndex((c) => c.id === swapWith.id);
  const nextCats = [...resolved.categories];
  nextCats[globalA] = swapWith;
  nextCats[globalB] = target;

  return {
    moved: true,
    newIndex: nextIdx,
    tierCount: tierItems.length,
    config: {
      ...resolved,
      categories: nextCats.map((c, i) => ({ ...c, order: i })),
      schemaVersion: 2,
      updatedAt: now,
    },
  };
}

/* ------------------------ Pass 5: Unified Grid, Compact Edit & Hidden Strip Helpers ------------------------ */

/**
 * Return all visible categories (excluding primary `htf_bias` and `hidden`) in ONE continuous
 * saved order: Quick-placed first, then former More/Advanced items.
 * Keeps `tier` intact in stored data for backward compatibility.
 */
export function getVisibleCategoriesInOrder(config: DailyBiasConfig): DailyBiasCategoryConfig[] {
  const resolved = resolveDailyBiasConfig(config);
  const quick: DailyBiasCategoryConfig[] = [];
  const rest: DailyBiasCategoryConfig[] = [];
  for (const c of resolved.categories) {
    if (c.id === "htf_bias" || c.tier === "hidden") continue;
    if (c.tier === "quick") quick.push(c);
    else rest.push(c);
  }
  return [...quick, ...rest];
}

/** Return all hidden categories (excluding primary `htf_bias`) for the Edit Mode Hidden strip. */
export function getHiddenCategories(config: DailyBiasConfig): DailyBiasCategoryConfig[] {
  const resolved = resolveDailyBiasConfig(config);
  return resolved.categories.filter((c) => c.id !== "htf_bias" && c.tier === "hidden");
}

/**
 * Reorder a visible category earlier (-1) or later (+1) in the unified continuous grid.
 * Preserves backward-compatible `tier` values so the new order survives reload and `getVisibleCategoriesInOrder`.
 */
export function reorderVisibleCategory(
  config: DailyBiasConfig,
  categoryId: string,
  delta: -1 | 1,
  now = Date.now(),
): { config: DailyBiasConfig; moved: boolean; newIndex: number; totalCount: number } {
  const resolved = resolveDailyBiasConfig(config);
  const visible = getVisibleCategoriesInOrder(resolved);
  const curIdx = visible.findIndex((c) => c.id === categoryId);
  const nextIdx = curIdx + delta;
  if (curIdx < 0 || nextIdx < 0 || nextIdx >= visible.length) {
    return { config: resolved, moved: false, newIndex: curIdx, totalCount: visible.length };
  }

  const nextVisible = [...visible];
  const moving = nextVisible[curIdx]!;
  const target = nextVisible[nextIdx]!;
  const nextMoving: DailyBiasCategoryConfig = { ...moving, tier: target.tier };
  const nextTarget: DailyBiasCategoryConfig = { ...target, tier: moving.tier };
  nextVisible[curIdx] = nextTarget;
  nextVisible[nextIdx] = nextMoving;

  const htf = resolved.categories.find((c) => c.id === "htf_bias");
  const hidden = resolved.categories.filter((c) => c.id !== "htf_bias" && c.tier === "hidden");
  const rebuilt = [...(htf ? [htf] : []), ...nextVisible, ...hidden].map((c, i) => ({ ...c, order: i }));

  return {
    moved: true,
    newIndex: nextIdx,
    totalCount: nextVisible.length,
    config: {
      ...resolved,
      categories: rebuilt,
      schemaVersion: 2,
      updatedAt: now,
    },
  };
}

/**
 * Drag-and-drop reorder a visible category to the position of `targetCategoryId` in the unified grid.
 */
export function moveVisibleCategoryToTarget(
  config: DailyBiasConfig,
  categoryId: string,
  targetCategoryId: string,
  now = Date.now(),
): DailyBiasConfig {
  if (!categoryId || !targetCategoryId || categoryId === targetCategoryId) return config;
  const resolved = resolveDailyBiasConfig(config);
  const visible = getVisibleCategoriesInOrder(resolved);
  const fromIdx = visible.findIndex((c) => c.id === categoryId);
  const toIdx = visible.findIndex((c) => c.id === targetCategoryId);
  if (fromIdx < 0 || toIdx < 0) return resolved;

  const targetTier = visible[toIdx]!.tier;
  const nextVisible = [...visible];
  const [moved] = nextVisible.splice(fromIdx, 1);
  nextVisible.splice(toIdx, 0, { ...moved!, tier: targetTier });

  const htf = resolved.categories.find((c) => c.id === "htf_bias");
  const hidden = resolved.categories.filter((c) => c.id !== "htf_bias" && c.tier === "hidden");
  const rebuilt = [...(htf ? [htf] : []), ...nextVisible, ...hidden].map((c, i) => ({ ...c, order: i }));

  return {
    ...resolved,
    categories: rebuilt,
    schemaVersion: 2,
    updatedAt: now,
  };
}

/**
 * Update compact edit sheet metadata for a category (rename, icon, color, Hidden/Visible).
 */
export function updateCategoryMeta(
  config: DailyBiasConfig,
  categoryId: string,
  patch: {
    label?: string;
    icon?: DailyBiasIconId;
    accentColor?: DailyBiasAccentId;
    hidden?: boolean;
  },
  now = Date.now(),
): DailyBiasConfig {
  const resolved = resolveDailyBiasConfig(config);
  const cleanLabel = patch.label !== undefined ? patch.label.trim() : undefined;

  const nextCategories = resolved.categories.map((c) => {
    if (c.id !== categoryId) return c;
    const nextTier: DailyBiasTier =
      patch.hidden === undefined || c.id === "htf_bias"
        ? c.tier
        : patch.hidden
          ? "hidden"
          : c.tier === "hidden"
            ? "more"
            : c.tier;
    return {
      ...c,
      ...(cleanLabel ? { label: cleanLabel } : {}),
      ...(patch.icon ? { icon: patch.icon } : {}),
      ...(patch.accentColor ? { accentColor: patch.accentColor } : {}),
      tier: nextTier,
    };
  });

  const nextSummary = cleanLabel
    ? (resolved.summaryFields ?? defaultSummaryFields()).map((f) =>
        f.id === categoryId ? { ...f, label: cleanLabel } : f,
      )
    : resolved.summaryFields;

  return {
    ...resolved,
    categories: nextCategories,
    ...(nextSummary ? { summaryFields: nextSummary } : {}),
    schemaVersion: 2,
    updatedAt: now,
  };
}

/** Restore a hidden category back into the visible grid with a single tap. */
export function restoreHiddenCategory(
  config: DailyBiasConfig,
  categoryId: string,
  now = Date.now(),
): DailyBiasConfig {
  return updateCategoryMeta(config, categoryId, { hidden: false }, now);
}


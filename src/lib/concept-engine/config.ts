/* ------------------------------------------------------------------ */
/*  Concept Engine — Configurable Weights, Density, Registry & Rules   */
/*  Tunable without touching detector, checklist, or rendering logic.  */
/* ------------------------------------------------------------------ */

import type { ConceptTimeframe, ConceptType } from "./types";

export type DensityMode = "minimal" | "normal" | "full";
export type ConceptProfileId = "my_setup" | "lecture";
export type CleanViewMode = "clean" | "show_all";

export interface TfVisualStyle {
  strokeWidth: number;
  strokeAlpha: number;
  fillAlpha: number;
}

export interface ImportanceRenderConfig {
  /** Base timeframe importance weight (Weekly > Daily > 4H > 1H > 15m > 1m > 5m). */
  timeframeWeights: Record<ConceptTimeframe, number>;
  /** Distance in ATR units where proximity score drops to 0.5. */
  proximityHalfLifeAtr: number;
  /** Half-life in hours for freshness decay per timeframe. */
  freshnessHalfLifeHours: Record<ConceptTimeframe, number>;
  /** Multiplier when a concept overlaps a higher-timeframe PD array or anchor level. */
  confluenceBoost: number;
  /** Extra multiplier for crucial 4H/1H OBs, FVGs, and IFVGs (especially after HTF sweeps). */
  crucialHtfBoost: number;
  /** Maximum non-anchor items shown per side of current price in Clean mode. */
  topKPerSideClean: number;
  /** Maximum non-anchor items shown per side of current price in Normal non-clean mode. */
  topKPerSideNormal: number;
  /** Max distance (in ATRs) for a qualified 1st Presented FVG to be considered nearby to setup validation. */
  fpfvgValidationMaxAtr: number;
  /** Fib ratios drawn on RTH ORG gap (user-specified: 0, 0.25, 0.5, 0.75, 1). */
  rthOrgFibLevels: readonly number[];
  /** Visual hierarchy per timeframe: higher TF = stronger outline & opacity, lower = fainter. */
  tfVisualScale: Record<ConceptTimeframe, TfVisualStyle>;
  /** Earliest ET minute of day for a VALID 1m SMT under My Setup (09:35 ET). */
  smtValid1mStartMinuteET: number;
  /** ATR tolerance when checking if a 1m SMT tapped a qualified FPFVG or HTF PD array. */
  smtPreconditionTouchAtr: number;
  /** Max age in hours for a 15m+ SMT from an earlier session to remain relevant in Clean view. */
  smtCleanHtfMaxAgeHours: Record<ConceptTimeframe, number>;
  /** Max distance in ATRs for an earlier-session 15m+ SMT to remain relevant in Clean view. */
  smtCleanHtfMaxAtr: number;
}

export interface DensityPreset {
  maxBoxesDesktop: number;
  maxBoxesMobile: number;
  maxLinesDesktop: number;
  maxLinesMobile: number;
  maxLabelsDesktop: number;
  maxLabelsMobile: number;
  maxReactionNotesDesktop: number;
  maxReactionNotesMobile: number;
  bucketLimit1m: number;
  bucketLimitHtf: number;
  bucketLimitMss: number;
  /** Show 1m Mitigation Blocks (confirmed: Full density only, hidden in Minimal/Normal). */
  show1mMitigationBlocks: boolean;
  /** Skip non-anchor boxes taller than this fraction of viewport height. */
  maxBoxViewportHeightRatio: number;
  /** Draw tall anchor boxes (e.g. RTH ORG) outline-only above this fraction. */
  maxBoxFillViewportHeightRatio: number;
  /** Pixels past live replay bar to extend active open boxes. */
  boxRightExtensionPx: number;
}

export interface SmtLineStyle {
  lineWidth: number;
  opacity: number;
}

export interface SmtScoringConfig {
  /** Correlated instrument pairs (base symbols without contract suffix). */
  correlatedPairs: ReadonlyArray<readonly [string, string]>;
  /** Base weight by timeframe (strictly Daily > 4h > 1h > 15m > 5m > 1m). */
  timeframeWeights: Record<ConceptTimeframe, number>;
  /** Half-life in hours for recency decay per timeframe. */
  recencyHalfLifeHours: Record<ConceptTimeframe, number>;
  /** Distance in ATR units where proximity factor drops to 0.5. */
  proximityHalfLifeAtr: number;
  /** Minimum weighted HTF score required to grade a 1m NY open setup A++. */
  aPlusPlusMinScore: number;
  /** Maximum lookback bars between swing 1 and diverging bar 2 per timeframe. */
  maxLookbackBars: Record<ConceptTimeframe, number>;
  /** Minimum recency factor for an HTF SMT to count as active / conflicting. */
  activeHtfMinRecency: number;
  /** Visual line thickness & opacity by timeframe (higher TF = thicker & more opaque). */
  lineStyles: Record<ConceptTimeframe, SmtLineStyle>;
}

/**
 * Config-driven key-level registry for the NY 9:30 Open Model (Path B).
 * To add a new key level later (e.g. Reflected FPFVG), write one detector and
 * append one entry here — no checklist logic changes required.
 */
export interface KeyLevelRegistryEntry {
  id: string;
  label: string;
  conceptTypes: readonly ConceptType[];
  /** When true, only concepts with `qualified !== false` match. */
  requireQualified?: boolean;
  /** Optional minimum timeframe filter (e.g., omit 1m noise if desired). */
  excludeTimeframes?: readonly ConceptTimeframe[];
}

export interface NyOpenModelConfig {
  /** NY 09:30 ET open in minutes from midnight ET. */
  openMinuteET: number;
  /** First eligible entry candle in minutes from midnight ET (09:34 ET). */
  firstEntryMinuteET: number;
  /** End of NY AM window for the 9:30 Open Model in minutes from midnight ET (11:30 ET). */
  windowEndMinuteET: number;
  /** Minimum planned Risk:Reward ratio for a full-room target (5:1 benchmark). */
  minRiskReward: number;
  /** Minimum R:R for 'Met with limited room' partial-taking setup (Month 02 Lec 03/04). */
  limitedRoomMinRR: number;
  /** Maximum intraday opposing-liquidity target R:R cap (null = no cap). */
  maxIntradayTargetRR: number | null;
  /** Stop buffer beyond diverging wick in ticks. */
  stopBufferTicks: number;
  /** ATR multiplier tolerance to consider price "at / tapped" a key level. */
  keyLevelTouchAtrTolerance: number;
  /** Registry of eligible Path B key levels (extensible without touching checklist code). */
  keyLevelRegistry: readonly KeyLevelRegistryEntry[];
}

export interface ConceptEngineConfig {
  /** Displacement candle minimum body multiple vs 14-bar median body. */
  displacementBodyMultiple: number;
  /** Displacement candle minimum body-to-range ratio (0..1). */
  displacementBodyRatio: number;
  /** Equal highs/lows clustering tolerance in ATR units. */
  equalLevelAtrTolerance: number;
  /** Minimum bars between two swings to form EQH/EQL. */
  equalLevelMinBars: number;
  /** Maximum bars between two swings to form EQH/EQL. */
  equalLevelMaxBars: number;
  /** Minimum FVG gap size in ticks on 1m (or ATR fraction on HTF). */
  fvgMinTicks1m: number;
  fvgMinAtrHtf: number;
  /** Minimum Volume Imbalance body-to-body gap in ticks (1m) or ATR fraction (HTF). */
  volumeImbalanceMinTicks1m: number;
  volumeImbalanceMinAtrHtf: number;
  /** Minimum Liquidity Void displacement range in ATR units. */
  liquidityVoidMinAtr: number;
  /** Max candles in a suspended cluster between two voids (Suspension Block). */
  suspensionClusterMaxCandles: number;
  /** Lookback bars on 1m for checking if FPFVG displacement swept nearby liquidity. */
  fpfvgLiquidityLookbackBars: number;
  /** Maximum trading days to carry forward FPFVG / ORG / HTF levels before aging out. */
  fpfvgMaxCarryDays: number;
  orgMaxCarryDays: number;
  /** Index futures symbols using Month 10 NY RTH clocks (09:30-16:00 ET). */
  indexFuturesSymbols: readonly string[];
  /** Chart overlay density presets (Minimal / Normal / Full). */
  density: Record<DensityMode, DensityPreset>;
  /** Weighted SMT divergence scoring & styling parameters (Tier 3). */
  smt: SmtScoringConfig;
  /** NY 9:30 Open Model parameters & extensible key-level registry (Tier 3). */
  nyOpen: NyOpenModelConfig;
  /** Importance-based Clean Chart weights, top-K caps, and TF visual hierarchy. */
  importance: ImportanceRenderConfig;
}

export const NY_OPEN_KEY_LEVEL_REGISTRY: readonly KeyLevelRegistryEntry[] = [
  {
    id: "qualified_fpfvg",
    label: "Qualified FPFVG",
    conceptTypes: ["fpfvg"],
    requireQualified: true,
  },
  // Reflected FPFVG is intentionally skipped until defined; add one line here once a detector exists.
  {
    id: "pdh_pdl",
    label: "PDH / PDL",
    conceptTypes: ["pdh", "pdl"],
  },
  {
    id: "ny_hl",
    label: "NY H / L",
    conceptTypes: ["ny_high", "ny_low"],
  },
  {
    id: "rth_org_gap",
    label: "RTH ORG Gap",
    conceptTypes: ["rth_org_gap"],
  },
  {
    id: "mitigation_block",
    label: "Mitigation Block",
    conceptTypes: ["mitigation_block"],
  },
  {
    id: "bisi_sibi",
    label: "BISI / SIBI",
    conceptTypes: ["bisi", "sibi"],
  },
];

export const DEFAULT_CONCEPT_ENGINE_CONFIG: ConceptEngineConfig = {
  displacementBodyMultiple: 1.75,
  displacementBodyRatio: 0.55,
  equalLevelAtrTolerance: 0.18,
  equalLevelMinBars: 3,
  equalLevelMaxBars: 80,
  fvgMinTicks1m: 1,
  fvgMinAtrHtf: 0.08,
  volumeImbalanceMinTicks1m: 1,
  volumeImbalanceMinAtrHtf: 0.04,
  liquidityVoidMinAtr: 1.6,
  suspensionClusterMaxCandles: 2,
  fpfvgLiquidityLookbackBars: 45,
  fpfvgMaxCarryDays: 5,
  orgMaxCarryDays: 5,
  indexFuturesSymbols: ["NQ", "MNQ", "ES", "MES", "YM", "MYM", "RTY", "M2K"],
  density: {
    minimal: {
      maxBoxesDesktop: 5,
      maxBoxesMobile: 3,
      maxLinesDesktop: 6,
      maxLinesMobile: 4,
      maxLabelsDesktop: 7,
      maxLabelsMobile: 4,
      maxReactionNotesDesktop: 2,
      maxReactionNotesMobile: 1,
      bucketLimit1m: 1,
      bucketLimitHtf: 2,
      bucketLimitMss: 1,
      show1mMitigationBlocks: false,
      maxBoxViewportHeightRatio: 0.45,
      maxBoxFillViewportHeightRatio: 0.35,
      boxRightExtensionPx: 68,
    },
    normal: {
      maxBoxesDesktop: 9,
      maxBoxesMobile: 5,
      maxLinesDesktop: 12,
      maxLinesMobile: 6,
      maxLabelsDesktop: 12,
      maxLabelsMobile: 7,
      maxReactionNotesDesktop: 3,
      maxReactionNotesMobile: 2,
      bucketLimit1m: 2,
      bucketLimitHtf: 3,
      bucketLimitMss: 2,
      show1mMitigationBlocks: false,
      maxBoxViewportHeightRatio: 0.55,
      maxBoxFillViewportHeightRatio: 0.45,
      boxRightExtensionPx: 86,
    },
    full: {
      maxBoxesDesktop: 20,
      maxBoxesMobile: 10,
      maxLinesDesktop: 22,
      maxLinesMobile: 12,
      maxLabelsDesktop: 22,
      maxLabelsMobile: 12,
      maxReactionNotesDesktop: 6,
      maxReactionNotesMobile: 3,
      bucketLimit1m: 5,
      bucketLimitHtf: 6,
      bucketLimitMss: 4,
      show1mMitigationBlocks: true,
      maxBoxViewportHeightRatio: 0.75,
      maxBoxFillViewportHeightRatio: 0.55,
      boxRightExtensionPx: 140,
    },
  },
  smt: {
    correlatedPairs: [
      ["MNQ", "MES"],
      ["NQ", "ES"],
      ["YM", "RTY"],
      ["MYM", "M2K"],
      ["MNQ", "MYM"],
      ["MES", "MYM"],
      ["NQ", "YM"],
      ["ES", "YM"],
      ["NQ", "RTY"],
      ["ES", "RTY"],
      ["MNQ", "M2K"],
      ["MES", "M2K"],
    ],
    timeframeWeights: {
      "1W": 1.15,
      "1D": 1.0,
      "4h": 0.8,
      "1h": 0.62,
      "15m": 0.45,
      "5m": 0.28,
      "1m": 0.15,
    },
    recencyHalfLifeHours: {
      "1W": 24 * 14,
      "1D": 24 * 5,
      "4h": 36,
      "1h": 14,
      "15m": 4,
      "5m": 1.5,
      "1m": 0.5,
    },
    proximityHalfLifeAtr: 2.5,
    aPlusPlusMinScore: 0.22,
    maxLookbackBars: {
      "1W": 20,
      "1D": 25,
      "4h": 32,
      "1h": 36,
      "15m": 40,
      "5m": 40,
      "1m": 45,
    },
    activeHtfMinRecency: 0.12,
    lineStyles: {
      "1W": { lineWidth: 2.6, opacity: 0.96 },
      "1D": { lineWidth: 2.4, opacity: 0.95 },
      "4h": { lineWidth: 2.1, opacity: 0.9 },
      "1h": { lineWidth: 1.8, opacity: 0.84 },
      "15m": { lineWidth: 1.5, opacity: 0.78 },
      "5m": { lineWidth: 1.25, opacity: 0.72 },
      "1m": { lineWidth: 1.1, opacity: 0.68 },
    },
  },
  nyOpen: {
    openMinuteET: 9 * 60 + 30,
    firstEntryMinuteET: 9 * 60 + 34,
    windowEndMinuteET: 11 * 60 + 30,
    minRiskReward: 5,
    limitedRoomMinRR: 1.5,
    maxIntradayTargetRR: 15,
    stopBufferTicks: 2,
    keyLevelTouchAtrTolerance: 0.6,
    keyLevelRegistry: NY_OPEN_KEY_LEVEL_REGISTRY,
  },
  importance: {
    timeframeWeights: {
      "1W": 1.35,
      "1D": 1.15,
      "4h": 0.95,
      "1h": 0.78,
      "15m": 0.45,
      "5m": 0.2,
      "1m": 0.35,
    },
    proximityHalfLifeAtr: 2.5,
    freshnessHalfLifeHours: {
      "1W": 24 * 14,
      "1D": 24 * 5,
      "4h": 48,
      "1h": 18,
      "15m": 6,
      "5m": 2,
      "1m": 1,
    },
    confluenceBoost: 1.45,
    crucialHtfBoost: 1.35,
    topKPerSideClean: 3,
    topKPerSideNormal: 5,
    fpfvgValidationMaxAtr: 3.0,
    rthOrgFibLevels: [0, 0.25, 0.5, 0.75, 1],
    tfVisualScale: {
      "1W": { strokeWidth: 1.5, strokeAlpha: 0.9, fillAlpha: 0.065 },
      "1D": { strokeWidth: 1.35, strokeAlpha: 0.84, fillAlpha: 0.058 },
      "4h": { strokeWidth: 1.15, strokeAlpha: 0.74, fillAlpha: 0.05 },
      "1h": { strokeWidth: 1.0, strokeAlpha: 0.64, fillAlpha: 0.042 },
      "15m": { strokeWidth: 0.85, strokeAlpha: 0.52, fillAlpha: 0.032 },
      "5m": { strokeWidth: 0.75, strokeAlpha: 0.42, fillAlpha: 0.025 },
      "1m": { strokeWidth: 0.75, strokeAlpha: 0.46, fillAlpha: 0.028 },
    },
    smtValid1mStartMinuteET: 9 * 60 + 35,
    smtPreconditionTouchAtr: 0.55,
    smtCleanHtfMaxAgeHours: {
      "1W": 24 * 14,
      "1D": 24 * 5,
      "4h": 48,
      "1h": 18,
      "15m": 6,
      "5m": 0,
      "1m": 0,
    },
    smtCleanHtfMaxAtr: 3.5,
  },
};

export function normalizeBaseSymbol(symbol: string): string {
  return symbol
    .toUpperCase()
    .replace(/\.F$/i, "")
    .replace(/[0-9!]+$/, "")
    .trim();
}

export function isIndexFuturesSymbol(
  symbol: string,
  config = DEFAULT_CONCEPT_ENGINE_CONFIG,
): boolean {
  return config.indexFuturesSymbols.includes(normalizeBaseSymbol(symbol));
}

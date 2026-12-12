/* ------------------------------------------------------------------ */
/*  Concept Engine — Configurable Weights, Density & Thresholds        */
/*  Tunable without touching detector or rendering logic.              */
/* ------------------------------------------------------------------ */

import type { ConceptTimeframe } from "./types";

export type DensityMode = "minimal" | "normal" | "full";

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
  /** Skip non-anchor boxes taller than this fraction of viewport height. */
  maxBoxViewportHeightRatio: number;
  /** Draw tall anchor boxes (e.g. RTH ORG) outline-only above this fraction. */
  maxBoxFillViewportHeightRatio: number;
  /** Pixels past live replay bar to extend active open boxes. */
  boxRightExtensionPx: number;
}

export interface SmtScoringConfig {
  /** Base weight by timeframe (strictly Daily > 4h > 1h > 15m > 5m > 1m). */
  timeframeWeights: Record<ConceptTimeframe, number>;
  /** Half-life in hours for recency decay per timeframe. */
  recencyHalfLifeHours: Record<ConceptTimeframe, number>;
  /** Distance in ATR units where proximity factor drops to 0.5. */
  proximityHalfLifeAtr: number;
  /** Minimum weighted HTF score required to grade a 1m NY open setup A++. */
  aPlusPlusMinScore: number;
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
  /** Weighted SMT divergence scoring parameters (Tier 3). */
  smt: SmtScoringConfig;
}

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
      maxReactionNotesDesktop: 3,
      maxReactionNotesMobile: 2,
      bucketLimit1m: 1,
      bucketLimitHtf: 2,
      bucketLimitMss: 1,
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
      maxReactionNotesDesktop: 5,
      maxReactionNotesMobile: 3,
      bucketLimit1m: 2,
      bucketLimitHtf: 3,
      bucketLimitMss: 2,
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
      maxReactionNotesDesktop: 10,
      maxReactionNotesMobile: 5,
      bucketLimit1m: 5,
      bucketLimitHtf: 6,
      bucketLimitMss: 4,
      maxBoxViewportHeightRatio: 0.75,
      maxBoxFillViewportHeightRatio: 0.55,
      boxRightExtensionPx: 140,
    },
  },
  smt: {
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
    aPlusPlusMinScore: 0.35,
  },
};

export function isIndexFuturesSymbol(symbol: string, config = DEFAULT_CONCEPT_ENGINE_CONFIG): boolean {
  const upper = symbol.toUpperCase().replace(/[0-9!]+$/, "");
  return config.indexFuturesSymbols.includes(upper);
}

/* ------------------------------------------------------------------ */
/*  Concept Engine — Configurable Weights & Thresholds                 */
/*  Tunable without touching detector logic.                           */
/* ------------------------------------------------------------------ */

import type { ConceptTimeframe } from "./types";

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
  /** Lookback bars on 1m for checking if FPFVG displacement swept nearby liquidity. */
  fpfvgLiquidityLookbackBars: number;
  /** Maximum trading days to carry forward FPFVG / ORG / HTF levels before aging out. */
  fpfvgMaxCarryDays: number;
  orgMaxCarryDays: number;
  /** Index futures symbols using Month 10 NY RTH clocks (09:30-16:00 ET). */
  indexFuturesSymbols: readonly string[];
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
  fpfvgLiquidityLookbackBars: 45,
  fpfvgMaxCarryDays: 5,
  orgMaxCarryDays: 5,
  indexFuturesSymbols: ["NQ", "MNQ", "ES", "MES", "YM", "MYM", "RTY", "M2K"],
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

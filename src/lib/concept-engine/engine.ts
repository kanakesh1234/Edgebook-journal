/* ------------------------------------------------------------------ */
/*  Concept Engine — Main Multi-Timeframe Orchestrator (Tier 1 + 2)    */
/*  Strictly deterministic, strictly zero-lookahead.                   */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "./config";
import { detectBlocks } from "./detectors/blocks";
import { detectFvgs } from "./detectors/fvg";
import { detectImbalancesAndSuspensionBlocks } from "./detectors/imbalances";
import { detectSessionAndReferenceLevels, detectSwingLiquidity } from "./detectors/liquidity";
import { detectIndexSessionClocks } from "./detectors/sessions";
import { detectSwingsAndStructure, type SwingPoint } from "./detectors/swings";
import { synthesizeReactionNotes } from "./reactions";
import type {
  ConceptEngineInput,
  ConceptEngineSnapshot,
  ConceptObject,
  ConceptTimeframe,
  ReactionEvent,
} from "./types";

const TF_ORDER: ConceptTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];

/** Defensive zero-lookahead slice ensuring no future candle ever enters a detector. */
function sliceToReplayTime(candles: readonly CandleData[], replayTime: number): CandleData[] {
  if (candles.length === 0) return [];
  let end = candles.length;
  while (end > 0 && candles[end - 1].time > replayTime) end--;
  return end === candles.length ? (candles as CandleData[]) : candles.slice(0, end);
}

export function evaluateConceptEngine(
  input: ConceptEngineInput,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ConceptEngineSnapshot {
  const { symbol, candlesByTimeframe, replayTime, tickSize } = input;
  const allConcepts: ConceptObject[] = [];
  const allReactions: ReactionEvent[] = [];

  let swings1m: SwingPoint[] | undefined;
  let candles1m: readonly CandleData[] = [];

  for (const tf of TF_ORDER) {
    const raw = candlesByTimeframe[tf];
    if (!raw || raw.length === 0) continue;
    const candles = sliceToReplayTime(raw, replayTime);
    if (candles.length === 0) continue;
    if (tf === "1m") candles1m = candles;

    // 1. Swings, Displacement, MSS, Dealing Range & OTE
    const struct = detectSwingsAndStructure(symbol, tf, candles, replayTime, config);
    if (tf === "1m") swings1m = struct.swings;
    allConcepts.push(...struct.concepts);

    // 2. Swing Liquidity (BSL/SSL, EQH/EQL)
    const swingLiq = detectSwingLiquidity(
      symbol,
      tf,
      candles,
      struct.swings,
      struct.atrSeries,
      tickSize,
      config,
    );
    allConcepts.push(...swingLiq);

    // 3. FVGs (BISI/SIBI, CE, IFVG, and 1m FPFVG with liquidity qualification)
    const fvgs = detectFvgs(
      symbol,
      tf,
      candles,
      replayTime,
      tickSize,
      struct.atrSeries,
      tf === "1m" ? swings1m : undefined,
      config,
    );
    allConcepts.push(...fvgs.concepts);
    allReactions.push(...fvgs.reactions);

    // 4. Order Blocks, Breaker Blocks & Mitigation Blocks
    const blocks = detectBlocks(symbol, tf, candles, struct.swings, struct.mssEvents, replayTime);
    allConcepts.push(...blocks.concepts);
    allReactions.push(...blocks.reactions);

    // 5. Tier 2: Volume Imbalances, Liquidity Voids & Suspension Blocks
    const imbalances = detectImbalancesAndSuspensionBlocks(
      symbol,
      tf,
      candles,
      replayTime,
      tickSize,
      struct.atrSeries,
      config,
    );
    allConcepts.push(...imbalances.concepts);
    allReactions.push(...imbalances.reactions);

    // 6. Session & Reference Levels + Index Futures Session Clocks (1m base)
    if (tf === "1m") {
      const refLevels = detectSessionAndReferenceLevels(symbol, candles, replayTime, tickSize, config);
      allConcepts.push(...refLevels);

      const clocks = detectIndexSessionClocks(symbol, candles, replayTime, config);
      allConcepts.push(...clocks);
    }
  }

  // Hard zero-lookahead invariant filter: nothing may appear before confirmedAt <= replayTime
  const safeConcepts = allConcepts.filter((c) => c.confirmedAt <= replayTime);
  const safeDetectorReactions = allReactions.filter((r) => r.time <= replayTime);

  // Deduplicate by deterministic id (last write wins)
  const byId = new Map<string, ConceptObject>();
  for (const c of safeConcepts) byId.set(c.id, c);

  const concepts = Array.from(byId.values()).sort((a, b) => b.priority - a.priority || b.startTime - a.startTime);

  // Synthesize plain-language chart-anchored Reaction Notes (strictly zero-lookahead)
  const reactions = synthesizeReactionNotes(symbol, concepts, candles1m, replayTime, safeDetectorReactions);

  return {
    symbol,
    replayTime,
    concepts,
    reactions,
  };
}

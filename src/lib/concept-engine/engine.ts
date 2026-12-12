/* ------------------------------------------------------------------ */
/*  Concept Engine — Main Multi-Timeframe Orchestrator (Tier 1)        */
/*  Strictly deterministic, strictly zero-lookahead.                   */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "./config";
import { detectBlocks } from "./detectors/blocks";
import { detectFvgs } from "./detectors/fvg";
import { detectSessionAndReferenceLevels, detectSwingLiquidity } from "./detectors/liquidity";
import { detectSwingsAndStructure, type SwingPoint } from "./detectors/swings";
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

  for (const tf of TF_ORDER) {
    const raw = candlesByTimeframe[tf];
    if (!raw || raw.length === 0) continue;
    const candles = sliceToReplayTime(raw, replayTime);
    if (candles.length === 0) continue;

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

    // 5. Session & Reference Levels (PDH/PDL, PWH/PWL, PDC, RTH ORG Gap, NY/Asia/London H/L, Midnight Open)
    if (tf === "1m") {
      const refLevels = detectSessionAndReferenceLevels(symbol, candles, replayTime, tickSize, config);
      allConcepts.push(...refLevels);
    }
  }

  // Hard zero-lookahead invariant filter: nothing may appear before confirmedAt <= replayTime
  const safeConcepts = allConcepts.filter((c) => c.confirmedAt <= replayTime);
  const safeReactions = allReactions.filter((r) => r.time <= replayTime);

  // Deduplicate by deterministic id (last write wins)
  const byId = new Map<string, ConceptObject>();
  for (const c of safeConcepts) byId.set(c.id, c);

  const concepts = Array.from(byId.values()).sort((a, b) => b.priority - a.priority || b.startTime - a.startTime);
  safeReactions.sort((a, b) => a.time - b.time);

  return {
    symbol,
    replayTime,
    concepts,
    reactions: safeReactions,
  };
}

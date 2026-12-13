/* ------------------------------------------------------------------ */
/*  Concept Engine — Main Multi-Timeframe Orchestrator (Tier 1 + 2)    */
/*  Strictly deterministic, strictly zero-lookahead.                   */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "./config";
import { detectBlocks } from "./detectors/blocks";
import { detectFvgs } from "./detectors/fvg";
import { detectImbalancesAndSuspensionBlocks } from "./detectors/imbalances";
import { detectLookbackRanges, detectSessionAndReferenceLevels, detectSwingLiquidity } from "./detectors/liquidity";
import { detectIndexSessionClocks } from "./detectors/sessions";
import { detectSwingsAndStructure, type SwingPoint } from "./detectors/swings";
import { synthesizeReactionNotes } from "./reactions";
import { tfDurationSec } from "./timezone";
import type {
  ConceptEngineInput,
  ConceptEngineSnapshot,
  ConceptObject,
  ConceptTimeframe,
  ReactionEvent,
} from "./types";

const TF_ORDER: ConceptTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];
const MAX_TF_CACHE = 128;

interface TfDetectionResult {
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
}

const htfDetectionCache = new Map<string, TfDetectionResult>();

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
  const useHtfCache = config === DEFAULT_CONCEPT_ENGINE_CONFIG;

  for (const tf of TF_ORDER) {
    const raw = candlesByTimeframe[tf];
    if (!raw || raw.length === 0) continue;
    const candles = sliceToReplayTime(raw, replayTime);
    if (candles.length === 0) continue;
    if (tf === "1m") candles1m = candles;

    // Lossless per-TF memoization for HTF (5m..1W): exact fingerprint of bar stream + completed count
    let htfCacheKey: string | null = null;
    if (useHtfCache && tf !== "1m") {
      const first = candles[0];
      const last = candles[candles.length - 1];
      const tfSec = tfDurationSec(tf);
      let completedCount = candles.length;
      while (completedCount > 0 && candles[completedCount - 1].time + tfSec > replayTime) {
        completedCount--;
      }
      const replayDay = Math.floor(replayTime / 86_400);
      htfCacheKey = `${symbol}|${tf}|${tickSize}|${replayDay}|${candles.length}|${completedCount}|${first.time}|${last.time}|${last.high}|${last.low}|${last.close}`;
      const hit = htfDetectionCache.get(htfCacheKey);
      if (hit) {
        allConcepts.push(...hit.concepts);
        allReactions.push(...hit.reactions);
        continue;
      }
    }

    const tfConcepts: ConceptObject[] = [];
    const tfReactions: ReactionEvent[] = [];

    // 1. Swings, Displacement, MSS, Dealing Range & OTE
    const struct = detectSwingsAndStructure(symbol, tf, candles, replayTime, config);
    if (tf === "1m") swings1m = struct.swings;
    tfConcepts.push(...struct.concepts);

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
    tfConcepts.push(...swingLiq);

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
    tfConcepts.push(...fvgs.concepts);
    tfReactions.push(...fvgs.reactions);

    // 4. Order Blocks, Breaker Blocks & Mitigation Blocks
    const blocks = detectBlocks(symbol, tf, candles, struct.swings, struct.mssEvents, replayTime);
    tfConcepts.push(...blocks.concepts);
    tfReactions.push(...blocks.reactions);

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
    tfConcepts.push(...imbalances.concepts);
    tfReactions.push(...imbalances.reactions);

    // 6. Session & Reference Levels + Index Futures Session Clocks (1m base)
    if (tf === "1m") {
      const refLevels = detectSessionAndReferenceLevels(symbol, candles, replayTime, tickSize, config);
      tfConcepts.push(...refLevels);

      const clocks = detectIndexSessionClocks(symbol, candles, replayTime, config);
      tfConcepts.push(...clocks);
    }

    // 7. IPDA 20 / 40 / 60 trading-day lookback ranges (1D base)
    if (tf === "1D") {
      const lookbacks = detectLookbackRanges(symbol, candles, replayTime);
      tfConcepts.push(...lookbacks);
    }

    if (htfCacheKey) {
      if (htfDetectionCache.size >= MAX_TF_CACHE) {
        const oldest = htfDetectionCache.keys().next().value;
        if (oldest !== undefined) htfDetectionCache.delete(oldest);
      }
      htfDetectionCache.set(htfCacheKey, { concepts: tfConcepts, reactions: tfReactions });
    }

    allConcepts.push(...tfConcepts);
    allReactions.push(...tfReactions);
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

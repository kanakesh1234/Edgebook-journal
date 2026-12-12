/* ------------------------------------------------------------------ */
/*  Concept Engine Evaluation Cache (LRU + Symmetric SMT + HTF Memo)   */
/*  Strictly deterministic & zero-lookahead: every cache key includes  */
/*  replayTime + exact candle-stream fingerprints.                     */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "./config";
import { evaluateSmtSuite } from "./detectors/smt";
import { evaluateConceptEngine } from "./engine";
import { tfDurationSec } from "./timezone";
import type {
  ConceptEngineInput,
  ConceptEngineSnapshot,
  ConceptTimeframe,
  SmtSuiteResult,
} from "./types";

const MAX_SNAPSHOT_CACHE = 64;
const MAX_SMT_CACHE = 64;
const TF_KEYS: ConceptTimeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D", "1W"];

const snapshotCache = new Map<string, ConceptEngineSnapshot>();
const smtCache = new Map<string, SmtSuiteResult>();

function lruGet<V>(map: Map<string, V>, key: string): V | undefined {
  const val = map.get(key);
  if (val !== undefined) {
    // Refresh recency
    map.delete(key);
    map.set(key, val);
  }
  return val;
}

function lruSet<V>(map: Map<string, V>, key: string, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

/** Fast O(1)-per-TF fingerprint capturing stream identity & last visible bar state. */
function fingerprintMap(
  candlesByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>>,
  replayTime: number,
  completedOnly = false,
): string {
  const parts: string[] = [];
  for (const tf of TF_KEYS) {
    const arr = candlesByTf[tf];
    if (!arr || arr.length === 0) continue;
    const tfSec = tfDurationSec(tf);
    let end = arr.length;
    if (completedOnly) {
      while (end > 0 && arr[end - 1].time + tfSec > replayTime) end--;
    } else {
      while (end > 0 && arr[end - 1].time > replayTime) end--;
    }
    if (end === 0) continue;
    const first = arr[0];
    const last = arr[end - 1];
    parts.push(`${tf}:${end}:${first.time}:${last.time}:${last.high}:${last.low}:${last.close}`);
  }
  return parts.join("|");
}

/**
 * Cached wrapper around `evaluateConceptEngine`.
 * Eliminates duplicate evaluations across dual chart panes and the NY 9:30 panel
 * at the same replayTime while remaining 100% deterministic & zero-lookahead.
 */
export function evaluateConceptEngineCached(
  input: ConceptEngineInput,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ConceptEngineSnapshot {
  // Bypass cache if a non-default custom config object is passed
  if (config !== DEFAULT_CONCEPT_ENGINE_CONFIG) {
    return evaluateConceptEngine(input, config);
  }
  const fp = fingerprintMap(input.candlesByTimeframe, input.replayTime, false);
  const key = `${input.symbol}|${input.replayTime}|${input.tickSize}|${fp}`;
  const hit = lruGet(snapshotCache, key);
  if (hit) return hit;

  const snap = evaluateConceptEngine(input, config);
  lruSet(snapshotCache, key, snap, MAX_SNAPSHOT_CACHE);
  return snap;
}

/**
 * Cached, pair-symmetric wrapper around `evaluateSmtSuite`.
 * Because SMT only inspects completed candles (barClose <= replayTime),
 * canonicalizing (A, B) eliminates 2 of 3 redundant evaluations across
 * primary pane, peer pane, and NY 9:30 checklist panel — and reuses HTF
 * SMT results across ticks when no new completed candle has closed.
 */
export function evaluateSmtSuiteCached(
  primarySymbol: string,
  peerSymbol: string | null,
  primaryByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>>,
  peerByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> | null,
  replayTime: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): SmtSuiteResult {
  if (!peerSymbol || !peerByTf || config !== DEFAULT_CONCEPT_ENGINE_CONFIG) {
    return evaluateSmtSuite(primarySymbol, peerSymbol, primaryByTf, peerByTf, replayTime, config);
  }

  // Canonical alphabetical pair ordering so (MNQ, MES) and (MES, MNQ) share one cache entry
  const swapped = primarySymbol > peerSymbol;
  const symA = swapped ? peerSymbol : primarySymbol;
  const symB = swapped ? primarySymbol : peerSymbol;
  const tfA = swapped ? peerByTf : primaryByTf;
  const tfB = swapped ? primaryByTf : peerByTf;

  // Completed-only fingerprint: if no new candle closed on any TF, cache hits across ticks too!
  const fpA = fingerprintMap(tfA, replayTime, true);
  const fpB = fingerprintMap(tfB, replayTime, true);
  // Bucket replayTime to the minute for recency scoring consistency
  const rtMin = Math.floor(replayTime / 60);
  const key = `${symA}<>${symB}|${rtMin}|${fpA}||${fpB}`;

  let res = lruGet(smtCache, key);
  if (!res) {
    res = evaluateSmtSuite(symA, symB, tfA, tfB, replayTime, config);
    lruSet(smtCache, key, res, MAX_SMT_CACHE);
  }

  if (!swapped) return res;
  const latest1mSwapped =
    res.peerConcepts
      .filter((c) => c.timeframe === "1m")
      .sort((a, b) => b.confirmedAt - a.confirmedAt)[0] ?? null;
  return {
    primarySymbol,
    pairedSymbol: peerSymbol,
    primaryConcepts: res.peerConcepts,
    peerConcepts: res.primaryConcepts,
    primaryReactions: res.peerReactions,
    peerReactions: res.primaryReactions,
    activeHtfSmts: res.activeHtfSmts,
    latest1mSmt: latest1mSwapped,
    dominantHtfDirection: res.dominantHtfDirection,
    alignedHtfScore: res.alignedHtfScore,
    conflict: res.conflict,
  };
}

/** Clear evaluation caches (useful in tests or when resetting session data). */
export function clearConceptEngineCache(): void {
  snapshotCache.clear();
  smtCache.clear();
}

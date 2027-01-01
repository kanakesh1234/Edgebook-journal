/* ------------------------------------------------------------------ */
/*  Tier 3 Detector: ES vs. NQ (and Correlated Index) SMT Divergence   */
/*  Multi-timeframe (1m, 5m, 15m, 1h, 4h, 1D), wick-extreme comparison */
/*  Config-driven TF weighting + recency + proximity + HTF conflict    */
/*  resolution. Strictly zero-lookahead (confirms on completing bar    */
/*  close: t2 + barSec <= replayTime).                                 */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  normalizeBaseSymbol,
  type ConceptEngineConfig,
} from "../config";
import { tfDurationSec } from "../timezone";
import type {
  ConceptObject,
  ConceptTimeframe,
  ReactionEvent,
  SmtConflictInfo,
  SmtSuiteResult,
} from "../types";
import { computeAtrSeries, detectSwingsAndStructure, type SwingPoint } from "./swings";

const SMT_TIMEFRAMES: readonly ConceptTimeframe[] = ["1D", "4h", "1h", "15m", "5m", "1m"];
const HTF_SMT_TIMEFRAMES: readonly ConceptTimeframe[] = ["1D", "4h", "1h", "15m"];

const TF_RANK: Record<ConceptTimeframe, number> = {
  "1W": 7,
  "1D": 6,
  "4h": 5,
  "1h": 4,
  "15m": 3,
  "5m": 2,
  "1m": 1,
};

function tfLabel(tf: ConceptTimeframe): string {
  switch (tf) {
    case "1W":
      return "1W";
    case "1D":
      return "1D";
    case "4h":
      return "4H";
    case "1h":
      return "1H";
    case "15m":
      return "15m";
    case "5m":
      return "5m";
    case "1m":
      return "1m";
  }
}

/** Find the best correlated partner symbol among loaded instruments using config pairs. */
export function findCorrelatedSymbol(
  primarySymbol: string,
  loadedSymbols: readonly string[],
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): string | null {
  const basePrimary = normalizeBaseSymbol(primarySymbol);
  const candidates = loadedSymbols.filter((s) => s !== primarySymbol);
  if (candidates.length === 0) return null;

  for (const [a, b] of config.smt.correlatedPairs) {
    const wanted = basePrimary === a ? b : basePrimary === b ? a : null;
    if (!wanted) continue;
    const match = candidates.find((s) => normalizeBaseSymbol(s) === wanted);
    if (match) return match;
  }
  return null;
}

function sliceClosedToReplay(
  candles: readonly CandleData[],
  barSec: number,
  replayTime: number,
): CandleData[] {
  if (candles.length === 0) return [];
  const out: CandleData[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.time > replayTime) break;
    // Closed if strictly before the last bar OR its close timestamp <= replayTime
    const isClosed =
      (i < candles.length - 1 && candles[i + 1].time <= replayTime) ||
      c.time + barSec <= replayTime;
    if (isClosed) out.push(c);
  }
  return out;
}

/** Find matching peer bar at exact time `t` or immediately preceding bar within `barSec` (never future). */
function findPeerBarAtOrBefore(
  peerByTime: Map<number, { idx: number; bar: CandleData }>,
  peerCandles: readonly CandleData[],
  t: number,
  barSec: number,
): { idx: number; bar: CandleData } | null {
  const exact = peerByTime.get(t);
  if (exact) return exact;
  // Binary search for latest peer bar with time <= t and >= t - barSec
  let lo = 0;
  let hi = peerCandles.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (peerCandles[mid].time <= t) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best >= 0 && t - peerCandles[best].time <= barSec) {
    return { idx: best, bar: peerCandles[best] };
  }
  return null;
}

interface RawSmtDetection {
  timeframe: ConceptTimeframe;
  direction: "bullish" | "bearish";
  t1: number;
  p1: number;
  t2: number;
  p2: number;
  corrT1: number;
  corrP1: number;
  corrT2: number;
  corrP2: number;
  confirmedAt: number;
  sweeperSymbol: string;
  nonSweeperSymbol: string;
  /** Reversal candle info (if confirmed on t2 or t2+1) for Reaction Notes. */
  reversalTime?: number;
  reversalPricePrimary?: number;
  reversalPricePeer?: number;
}

/**
 * Detect wick divergences on a single timeframe between primary and peer instruments.
 * Zero lookahead: only examines closed bars (`c.time + barSec <= replayTime`) and
 * confirmed prior swings (`swing.confirmedAt <= t2`).
 */
export function detectTimeframeSmt(
  primarySymbol: string,
  peerSymbol: string,
  timeframe: ConceptTimeframe,
  primaryRaw: readonly CandleData[],
  peerRaw: readonly CandleData[],
  replayTime: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): RawSmtDetection[] {
  const barSec = tfDurationSec(timeframe);
  const pCandles = sliceClosedToReplay(primaryRaw, barSec, replayTime);
  const cCandles = sliceClosedToReplay(peerRaw, barSec, replayTime);
  if (pCandles.length < 5 || cCandles.length < 5) return [];

  const pStruct = detectSwingsAndStructure(primarySymbol, timeframe, pCandles, replayTime, config);
  const cStruct = detectSwingsAndStructure(peerSymbol, timeframe, cCandles, replayTime, config);

  const peerByTime = new Map<number, { idx: number; bar: CandleData }>();
  for (let i = 0; i < cCandles.length; i++) {
    peerByTime.set(cCandles[i].time, { idx: i, bar: cCandles[i] });
  }

  const pSwingsHigh = pStruct.swings.filter((s) => s.kind === "high");
  const pSwingsLow = pStruct.swings.filter((s) => s.kind === "low");
  const cSwingsHigh = cStruct.swings.filter((s) => s.kind === "high");
  const cSwingsLow = cStruct.swings.filter((s) => s.kind === "low");

  const maxBars = config.smt.maxLookbackBars[timeframe] ?? 40;
  const maxTimeSpan = maxBars * barSec;
  const detections: RawSmtDetection[] = [];

  const consumedHighPairs = new Set<number>();
  const consumedLowPairs = new Set<number>();

  // Helper: find matching peer swing near primary swing time t1 (within +-2 bars, confirmed <= curTime)
  const findPairedSwing = (
    peerSwings: readonly SwingPoint[],
    targetTime: number,
    curTime: number,
  ): SwingPoint | null => {
    let best: SwingPoint | null = null;
    let bestDist = Infinity;
    for (const s of peerSwings) {
      if (s.confirmedAt > curTime) continue;
      const dist = Math.abs(s.time - targetTime);
      if (dist <= barSec * 2 && dist < bestDist) {
        best = s;
        bestDist = dist;
      }
    }
    return best;
  };

  for (let i = 3; i < pCandles.length; i++) {
    const pBar = pCandles[i];
    const t2 = pBar.time;
    const confirmedAt = t2 + barSec;
    if (confirmedAt > replayTime) break;

    const peerMatch = findPeerBarAtOrBefore(peerByTime, cCandles, t2, barSec);
    if (!peerMatch) continue;
    const cBar = peerMatch.bar;
    const ci = peerMatch.idx;

    // ----------------------------------------------------------------
    // 1. BEARISH SMT (High wick divergence)
    // ----------------------------------------------------------------
    // Find most recent confirmed primary swing high prior to bar i within lookback
    let candidateHigh: SwingPoint | null = null;
    for (let k = pSwingsHigh.length - 1; k >= 0; k--) {
      const sh = pSwingsHigh[k];
      if (sh.confirmedIndex < i && t2 - sh.time >= barSec * 2 && t2 - sh.time <= maxTimeSpan) {
        candidateHigh = sh;
        break;
      }
    }

    if (candidateHigh && !consumedHighPairs.has(candidateHigh.time)) {
      const peerHigh = findPairedSwing(cSwingsHigh, candidateHigh.time, t2);
      if (peerHigh) {
        // Compute max wick highs strictly between t1 and t2 (inclusive of t2)
        let pMaxHigh = -Infinity;
        let pMinLowBetween = Infinity;
        for (let m = candidateHigh.index + 1; m <= i; m++) {
          if (pCandles[m].high > pMaxHigh) pMaxHigh = pCandles[m].high;
          if (pCandles[m].low < pMinLowBetween) pMinLowBetween = pCandles[m].low;
        }
        let cMaxHigh = -Infinity;
        let cMinLowBetween = Infinity;
        for (let m = peerHigh.index + 1; m <= ci; m++) {
          if (cCandles[m].high > cMaxHigh) cMaxHigh = cCandles[m].high;
          if (cCandles[m].low < cMinLowBetween) cMinLowBetween = cCandles[m].low;
        }

        const primarySweptNow =
          pBar.high > candidateHigh.price &&
          pMaxHigh === pBar.high &&
          cMaxHigh <= peerHigh.price;

        const peerSweptNow =
          cBar.high > peerHigh.price &&
          cMaxHigh === cBar.high &&
          pMaxHigh <= candidateHigh.price;

        // Require the non-sweeping instrument to be printing a genuine local high (top 40% of range)
        const cRange = Math.max(1e-9, peerHigh.price - cMinLowBetween);
        const pRange = Math.max(1e-9, candidateHigh.price - pMinLowBetween);

        if (primarySweptNow && cBar.high >= peerHigh.price - cRange * 0.45) {
          consumedHighPairs.add(candidateHigh.time);
          const rev = checkBearishReversal(pCandles, i, candidateHigh.price, cCandles, ci, barSec, replayTime);
          detections.push({
            timeframe,
            direction: "bearish",
            t1: candidateHigh.time,
            p1: candidateHigh.price,
            t2,
            p2: pBar.high,
            corrT1: peerHigh.time,
            corrP1: peerHigh.price,
            corrT2: cBar.time,
            corrP2: cBar.high,
            confirmedAt,
            sweeperSymbol: primarySymbol,
            nonSweeperSymbol: peerSymbol,
            ...rev,
          });
        } else if (peerSweptNow && pBar.high >= candidateHigh.price - pRange * 0.45) {
          consumedHighPairs.add(candidateHigh.time);
          const rev = checkBearishReversal(pCandles, i, candidateHigh.price, cCandles, ci, barSec, replayTime);
          detections.push({
            timeframe,
            direction: "bearish",
            t1: candidateHigh.time,
            p1: candidateHigh.price,
            t2,
            p2: pBar.high,
            corrT1: peerHigh.time,
            corrP1: peerHigh.price,
            corrT2: cBar.time,
            corrP2: cBar.high,
            confirmedAt,
            sweeperSymbol: peerSymbol,
            nonSweeperSymbol: primarySymbol,
            ...rev,
          });
        }
      }
    }

    // ----------------------------------------------------------------
    // 2. BULLISH SMT (Low wick divergence)
    // ----------------------------------------------------------------
    let candidateLow: SwingPoint | null = null;
    for (let k = pSwingsLow.length - 1; k >= 0; k--) {
      const sl = pSwingsLow[k];
      if (sl.confirmedIndex < i && t2 - sl.time >= barSec * 2 && t2 - sl.time <= maxTimeSpan) {
        candidateLow = sl;
        break;
      }
    }

    if (candidateLow && !consumedLowPairs.has(candidateLow.time)) {
      const peerLow = findPairedSwing(cSwingsLow, candidateLow.time, t2);
      if (peerLow) {
        let pMinLow = Infinity;
        let pMaxHighBetween = -Infinity;
        for (let m = candidateLow.index + 1; m <= i; m++) {
          if (pCandles[m].low < pMinLow) pMinLow = pCandles[m].low;
          if (pCandles[m].high > pMaxHighBetween) pMaxHighBetween = pCandles[m].high;
        }
        let cMinLow = Infinity;
        let cMaxHighBetween = -Infinity;
        for (let m = peerLow.index + 1; m <= ci; m++) {
          if (cCandles[m].low < cMinLow) cMinLow = cCandles[m].low;
          if (cCandles[m].high > cMaxHighBetween) cMaxHighBetween = cCandles[m].high;
        }

        const primarySweptNow =
          pBar.low < candidateLow.price &&
          pMinLow === pBar.low &&
          cMinLow >= peerLow.price;

        const peerSweptNow =
          cBar.low < peerLow.price &&
          cMinLow === cBar.low &&
          pMinLow >= candidateLow.price;

        const cRange = Math.max(1e-9, cMaxHighBetween - peerLow.price);
        const pRange = Math.max(1e-9, pMaxHighBetween - candidateLow.price);

        if (primarySweptNow && cBar.low <= peerLow.price + cRange * 0.45) {
          consumedLowPairs.add(candidateLow.time);
          const rev = checkBullishReversal(pCandles, i, candidateLow.price, cCandles, ci, barSec, replayTime);
          detections.push({
            timeframe,
            direction: "bullish",
            t1: candidateLow.time,
            p1: candidateLow.price,
            t2,
            p2: pBar.low,
            corrT1: peerLow.time,
            corrP1: peerLow.price,
            corrT2: cBar.time,
            corrP2: cBar.low,
            confirmedAt,
            sweeperSymbol: primarySymbol,
            nonSweeperSymbol: peerSymbol,
            ...rev,
          });
        } else if (peerSweptNow && pBar.low <= candidateLow.price + pRange * 0.45) {
          consumedLowPairs.add(candidateLow.time);
          const rev = checkBullishReversal(pCandles, i, candidateLow.price, cCandles, ci, barSec, replayTime);
          detections.push({
            timeframe,
            direction: "bullish",
            t1: candidateLow.time,
            p1: candidateLow.price,
            t2,
            p2: pBar.low,
            corrT1: peerLow.time,
            corrP1: peerLow.price,
            corrT2: cBar.time,
            corrP2: cBar.low,
            confirmedAt,
            sweeperSymbol: peerSymbol,
            nonSweeperSymbol: primarySymbol,
            ...rev,
          });
        }
      }
    }
  }

  return detections;
}

function checkBearishReversal(
  pCandles: readonly CandleData[],
  i: number,
  swingHigh: number,
  cCandles: readonly CandleData[],
  ci: number,
  barSec: number,
  replayTime: number,
): { reversalTime?: number; reversalPricePrimary?: number; reversalPricePeer?: number } {
  const b0 = pCandles[i];
  const cb0 = cCandles[ci];
  // Immediate rejection close on completing bar
  if (b0.close < b0.open || b0.close < swingHigh) {
    return { reversalTime: b0.time, reversalPricePrimary: b0.high, reversalPricePeer: cb0.high };
  }
  // Or next closed bar (strictly <= replayTime)
  if (i + 1 < pCandles.length && pCandles[i + 1].time + barSec <= replayTime) {
    const b1 = pCandles[i + 1];
    const cb1 = cCandles[Math.min(ci + 1, cCandles.length - 1)];
    if (b1.close < b1.open) {
      return { reversalTime: b1.time, reversalPricePrimary: b1.high, reversalPricePeer: cb1.high };
    }
  }
  return {};
}

function checkBullishReversal(
  pCandles: readonly CandleData[],
  i: number,
  swingLow: number,
  cCandles: readonly CandleData[],
  ci: number,
  barSec: number,
  replayTime: number,
): { reversalTime?: number; reversalPricePrimary?: number; reversalPricePeer?: number } {
  const b0 = pCandles[i];
  const cb0 = cCandles[ci];
  if (b0.close > b0.open || b0.close > swingLow) {
    return { reversalTime: b0.time, reversalPricePrimary: b0.low, reversalPricePeer: cb0.low };
  }
  if (i + 1 < pCandles.length && pCandles[i + 1].time + barSec <= replayTime) {
    const b1 = pCandles[i + 1];
    const cb1 = cCandles[Math.min(ci + 1, cCandles.length - 1)];
    if (b1.close > b1.open) {
      return { reversalTime: b1.time, reversalPricePrimary: b1.low, reversalPricePeer: cb1.low };
    }
  }
  return {};
}

/**
 * Evaluate full multi-timeframe SMT suite between two correlated instruments.
 * Returns slope-line ConceptObjects for BOTH panes, zero-lookahead SMT reaction notes,
 * weighted recency/proximity scores, and HTF conflict resolution.
 */
export function evaluateSmtSuite(
  primarySymbol: string,
  peerSymbol: string | null,
  primaryByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>>,
  peerByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> | null,
  replayTime: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): SmtSuiteResult {
  if (!peerSymbol || !peerByTf) {
    return {
      primarySymbol,
      pairedSymbol: null,
      primaryConcepts: [],
      peerConcepts: [],
      primaryReactions: [],
      peerReactions: [],
      activeHtfSmts: [],
      latest1mSmt: null,
      dominantHtfDirection: null,
      alignedHtfScore: 0,
      conflict: null,
    };
  }

  const primaryConcepts: ConceptObject[] = [];
  const peerConcepts: ConceptObject[] = [];
  const primaryReactions: ReactionEvent[] = [];
  const peerReactions: ReactionEvent[] = [];

  for (const tf of SMT_TIMEFRAMES) {
    const pRaw = primaryByTf[tf];
    const cRaw = peerByTf[tf];
    if (!pRaw?.length || !cRaw?.length) continue;

    const barSec = tfDurationSec(tf);
    const pClosed = sliceClosedToReplay(pRaw, barSec, replayTime);
    if (pClosed.length === 0) continue;
    const atrSeries = computeAtrSeries(pClosed, 14);
    const curAtr = atrSeries[atrSeries.length - 1] || 1;
    const curPrice = pClosed[pClosed.length - 1].close;

    const rawDetections = detectTimeframeSmt(
      primarySymbol,
      peerSymbol,
      tf,
      pRaw,
      cRaw,
      replayTime,
      config,
    );

    const tfWeight = config.smt.timeframeWeights[tf] ?? 0.2;
    const halfLifeHours = config.smt.recencyHalfLifeHours[tf] ?? 2;
    const labelText = `${tfLabel(tf)} SMT`;
    const basePriority = tf === "1D" ? 10 : tf === "4h" ? 10 : tf === "1h" ? 9 : tf === "15m" ? 9 : 8;

    for (const d of rawDetections) {
      if (d.confirmedAt > replayTime) continue;

      const ageHours = Math.max(0, (replayTime - d.confirmedAt) / 3600);
      const recencyScore = Math.pow(0.5, ageHours / Math.max(0.1, halfLifeHours));
      const distAtr = curAtr > 0 ? Math.abs(curPrice - d.p2) / curAtr : 0;
      const proximityScore = Math.pow(0.5, distAtr / Math.max(0.25, config.smt.proximityHalfLifeAtr));
      const totalScore = Number((tfWeight * recencyScore * proximityScore).toFixed(4));

      const sideWord = d.direction === "bearish" ? "high" : "low";
      const reason = `${d.sweeperSymbol} swept the ${sideWord}, ${d.nonSweeperSymbol} did not (${labelText} ${d.direction}).`;
      const smtMeta = {
        sweeperSymbol: d.sweeperSymbol,
        nonSweeperSymbol: d.nonSweeperSymbol,
        tfWeight,
        recencyScore: Number(recencyScore.toFixed(3)),
        proximityScore: Number(proximityScore.toFixed(3)),
        totalScore,
        ageHours: Number(ageHours.toFixed(2)),
      };

      const primaryId = `${primarySymbol}:${tf}:smt:${d.direction}:${d.t1}:${d.t2}`;
      const peerId = `${peerSymbol}:${tf}:smt:${d.direction}:${d.corrT1}:${d.corrT2}`;

      primaryConcepts.push({
        id: primaryId,
        symbol: primarySymbol,
        correlatedSymbol: peerSymbol,
        type: "smt_divergence",
        category: "smt",
        timeframe: tf,
        direction: d.direction,
        status: "active",
        startTime: d.t1,
        endTime: d.t2,
        confirmedAt: d.confirmedAt,
        high: Math.max(d.p1, d.p2),
        low: Math.min(d.p1, d.p2),
        anchors: {
          t1: d.t1,
          p1: d.p1,
          t2: d.t2,
          p2: d.p2,
          corrT1: d.corrT1,
          corrP1: d.corrP1,
          corrT2: d.corrT2,
          corrP2: d.corrP2,
        },
        smtMeta,
        label: labelText,
        reason,
        lectureRef: "Core Content Month 5 & Month 10 · Intermarket SMT Divergence",
        priority: basePriority,
      });

      peerConcepts.push({
        id: peerId,
        symbol: peerSymbol,
        correlatedSymbol: primarySymbol,
        type: "smt_divergence",
        category: "smt",
        timeframe: tf,
        direction: d.direction,
        status: "active",
        startTime: d.corrT1,
        endTime: d.corrT2,
        confirmedAt: d.confirmedAt,
        high: Math.max(d.corrP1, d.corrP2),
        low: Math.min(d.corrP1, d.corrP2),
        anchors: {
          t1: d.corrT1,
          p1: d.corrP1,
          t2: d.corrT2,
          p2: d.corrP2,
          corrT1: d.t1,
          corrP1: d.p1,
          corrT2: d.t2,
          corrP2: d.p2,
        },
        smtMeta,
        label: labelText,
        reason,
        lectureRef: "Core Content Month 5 & Month 10 · Intermarket SMT Divergence",
        priority: basePriority,
      });

      if (d.reversalTime !== undefined && d.reversalTime <= replayTime) {
        const headline = `${d.sweeperSymbol} swept the ${sideWord}, ${d.nonSweeperSymbol} did not: ${labelText}. Price reversed.`;
        primaryReactions.push({
          id: `${primaryId}:smt_confirm:${d.reversalTime}`,
          conceptId: primaryId,
          symbol: primarySymbol,
          time: d.reversalTime,
          price: d.reversalPricePrimary ?? d.p2,
          kind: "smt_confirm",
          headline,
          detail: `${reason} Score ${totalScore.toFixed(2)} (TF weight ${tfWeight.toFixed(2)}, recency ${recencyScore.toFixed(2)}).`,
          confluenceIds: [primaryId],
        });
        peerReactions.push({
          id: `${peerId}:smt_confirm:${d.reversalTime}`,
          conceptId: peerId,
          symbol: peerSymbol,
          time: d.reversalTime,
          price: d.reversalPricePeer ?? d.corrP2,
          kind: "smt_confirm",
          headline,
          detail: `${reason} Score ${totalScore.toFixed(2)} (TF weight ${tfWeight.toFixed(2)}, recency ${recencyScore.toFixed(2)}).`,
          confluenceIds: [peerId],
        });
      }
    }
  }

  // Gather active HTF SMTs (1D, 4h, 1h, 15m) with sufficient recency, taking the latest per TF
  const latestByHtf = new Map<ConceptTimeframe, ConceptObject>();
  for (const c of primaryConcepts) {
    if (!HTF_SMT_TIMEFRAMES.includes(c.timeframe)) continue;
    if ((c.smtMeta?.recencyScore ?? 0) < config.smt.activeHtfMinRecency) continue;
    const prev = latestByHtf.get(c.timeframe);
    if (!prev || c.confirmedAt > prev.confirmedAt) {
      latestByHtf.set(c.timeframe, c);
    }
  }

  const activeHtfSmts = Array.from(latestByHtf.values()).sort(
    (a, b) => TF_RANK[b.timeframe] - TF_RANK[a.timeframe] || b.confirmedAt - a.confirmedAt,
  );

  let dominantHtfDirection: "bullish" | "bearish" | null = null;
  let alignedHtfScore = 0;
  let conflict: SmtConflictInfo | null = null;

  if (activeHtfSmts.length > 0) {
    const winner = activeHtfSmts[0];
    dominantHtfDirection = winner.direction === "bullish" ? "bullish" : "bearish";

    const opposing = activeHtfSmts.find((c) => c.direction !== winner.direction);
    if (opposing) {
      const wDir = winner.direction as "bullish" | "bearish";
      const lDir = opposing.direction as "bullish" | "bearish";
      conflict = {
        hasConflict: true,
        winnerTf: winner.timeframe,
        winnerDirection: wDir,
        loserTf: opposing.timeframe,
        loserDirection: lDir,
        summary: `${tfLabel(winner.timeframe)} ${wDir} SMT overrides ${tfLabel(opposing.timeframe)} ${lDir} SMT (higher TF wins).`,
      };
    }

    for (const c of activeHtfSmts) {
      if (c.direction === dominantHtfDirection) {
        alignedHtfScore += c.smtMeta?.totalScore ?? 0;
      }
    }
    alignedHtfScore = Number(alignedHtfScore.toFixed(3));
  }

  const latest1mSmt =
    primaryConcepts
      .filter((c) => c.timeframe === "1m")
      .sort((a, b) => b.confirmedAt - a.confirmedAt)[0] ?? null;

  return {
    primarySymbol,
    pairedSymbol: peerSymbol,
    primaryConcepts,
    peerConcepts,
    primaryReactions,
    peerReactions,
    activeHtfSmts,
    latest1mSmt,
    dominantHtfDirection,
    alignedHtfScore,
    conflict,
  };
}

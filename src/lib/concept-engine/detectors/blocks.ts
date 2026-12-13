/* ------------------------------------------------------------------ */
/*  Tier 1 Detector: Order Blocks (OB + Mean Threshold),               */
/*  Breaker Blocks (Highest Precedence), & Mitigation Blocks.          */
/*  Confirmed user OB rule: last consecutive opposing candle(s) before */
/*  MSS/displacement, box = body open to wick extreme, MT = 50% body.  */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { tfDurationSec } from "../timezone";
import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "../types";
import type { MssEvent, SwingPoint } from "./swings";

function tfShort(tf: ConceptTimeframe): string {
  return tf === "1D" ? "1D" : tf === "1W" ? "1W" : tf.toUpperCase();
}

export interface BlocksResult {
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
}

/** Find the last consecutive opposing candle(s) ending at or before `beforeIdx`. */
function findConsecutiveOpposingCandles(
  candles: readonly CandleData[],
  beforeIdx: number,
  needDownCandles: boolean,
  maxScan = 12,
): { startIdx: number; endIdx: number } | null {
  let endIdx = -1;
  for (let i = beforeIdx; i >= Math.max(0, beforeIdx - maxScan); i--) {
    const c = candles[i];
    const isMatch = needDownCandles ? c.close < c.open : c.close > c.open;
    if (isMatch) {
      endIdx = i;
      break;
    }
  }
  if (endIdx < 0) return null;

  let startIdx = endIdx;
  while (startIdx > 0) {
    const prev = candles[startIdx - 1];
    const isMatch = needDownCandles ? prev.close < prev.open : prev.close > prev.open;
    if (isMatch) startIdx--;
    else break;
  }
  return { startIdx, endIdx };
}

function buildBlockGeometry(candles: readonly CandleData[], startIdx: number, endIdx: number, bullish: boolean) {
  let bodyHigh = -Infinity;
  let bodyLow = Infinity;
  let wickHigh = -Infinity;
  let wickLow = Infinity;

  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    bodyHigh = Math.max(bodyHigh, Math.max(c.open, c.close));
    bodyLow = Math.min(bodyLow, Math.min(c.open, c.close));
    wickHigh = Math.max(wickHigh, c.high);
    wickLow = Math.min(wickLow, c.low);
  }

  // Confirmed rule: box from body open to wick extreme, MT = 50% of body
  const high = bullish ? bodyHigh : wickHigh;
  const low = bullish ? wickLow : bodyLow;
  const mt = (bodyHigh + bodyLow) / 2;
  return { high, low, mt, startTime: candles[startIdx].time };
}

function buildFullRangeGeometry(candles: readonly CandleData[], idx: number) {
  const c = candles[idx];
  return {
    high: c.high,
    low: c.low,
    mt: (c.high + c.low) / 2,
    startTime: c.time,
  };
}

function buildBodyOnlyGeometry(candles: readonly CandleData[], idx: number) {
  const c = candles[idx];
  const high = Math.max(c.open, c.close);
  const low = Math.min(c.open, c.close);
  return {
    high,
    low,
    mt: (high + low) / 2,
    startTime: c.time,
  };
}

export function detectBlocks(
  symbol: string,
  timeframe: ConceptTimeframe,
  candles: readonly CandleData[],
  swings: readonly SwingPoint[],
  mssEvents: readonly MssEvent[],
  replayTime: number,
): BlocksResult {
  const concepts: ConceptObject[] = [];
  const reactions: ReactionEvent[] = [];
  if (candles.length < 5 || mssEvents.length === 0) return { concepts, reactions };

  const barSec = tfDurationSec(timeframe);
  const isLtf = timeframe === "1m" || timeframe === "5m";
  const isClosed = (idx: number) =>
    idx < candles.length - 1 || candles[idx].time + barSec <= replayTime;

  const seenObTimes = new Set<number>();

  for (const mss of mssEvents) {
    const bullish = mss.direction === "bullish";

    // 1. Order Block: last consecutive opposing candle(s) prior to a DISPLACEMENT MSS leg
    // (Month 3 L4 / Month 4 L3: an OB requires energetic displacement breaking structure.)
    if (mss.isDisplacement) {
      const obSpan = findConsecutiveOpposingCandles(candles, mss.index - 1, bullish);
      if (obSpan) {
        const geom = buildBlockGeometry(candles, obSpan.startIdx, obSpan.endIdx, bullish);
        if (!seenObTimes.has(geom.startTime)) {
          seenObTimes.add(geom.startTime);

          let status: ConceptObject["status"] = "active";
          let invalidatedAt: number | undefined;
          let mtLogged = false;

          for (let j = mss.index + 1; j < candles.length; j++) {
            if (!isClosed(j)) break;
            const cj = candles[j];
            // Invalidated if body closes through distal edge
            if (bullish && cj.close < geom.low) {
              status = "mitigated";
              invalidatedAt = cj.time + barSec;
              break;
            }
            if (!bullish && cj.close > geom.high) {
              status = "mitigated";
              invalidatedAt = cj.time + barSec;
              break;
            }
            // Mean Threshold respect
            const touchesMt = cj.low <= geom.mt && cj.high >= geom.mt;
            const respectsMt = bullish ? cj.close >= geom.mt : cj.close <= geom.mt;
            if (touchesMt && respectsMt && !mtLogged) {
              mtLogged = true;
              status = "touched";
              reactions.push({
                id: `${symbol}:${timeframe}:mt:${geom.startTime}:${cj.time}`,
                conceptId: `${symbol}:${timeframe}:order_block:${geom.startTime}`,
                symbol,
                time: cj.time,
                price: geom.mt,
                kind: "mt_respect",
                headline: `Respected ${tfShort(timeframe)} ${bullish ? "Bull" : "Bear"} OB Mean Threshold`,
                detail: `Price tested the 50% body Mean Threshold of the ${tfShort(timeframe)} Order Block and closed back on the ${mss.direction} side.`,
                confluenceIds: [],
              });
            }
          }

          concepts.push({
            id: `${symbol}:${timeframe}:order_block:${geom.startTime}`,
            symbol,
            type: "order_block",
            category: "blocks",
            timeframe,
            direction: mss.direction,
            status,
            startTime: geom.startTime,
            endTime: invalidatedAt ?? null,
            confirmedAt: mss.confirmedAt,
            mitigatedAt: invalidatedAt,
            high: geom.high,
            low: geom.low,
            midpoint: geom.mt,
            label: `${tfShort(timeframe)} ${bullish ? "Bull" : "Bear"} OB`,
            reason: `Last opposing candle(s) prior to ${tfShort(timeframe)} ${mss.direction} displacement MSS (MT = 50% body).`,
            lectureRef: "Month 3 · Lecture 4 / Month 4 · Lecture 3 (Order Blocks)",
            priority: timeframe === "1m" ? 5 : timeframe === "1D" || timeframe === "4h" ? 8 : 7,
          });
        }
      }
    }

    // 2. Breaker Block vs Mitigation Block at the broken intervening swing
    // On 1m/5m, require displacement so micro-chop swings don't emit stacked Breaker/Mitigation noise.
    if (isLtf && !mss.isDisplacement) continue;

    const broken = mss.brokenSwing;
    // Find prior swings of the opposite kind before `broken` to classify Stop Run (Breaker) vs Failure Swing (Mitigation)
    const oppKind = bullish ? "low" : "high";
    const priorOppSwings = swings.filter(
      (s) => s.kind === oppKind && s.index < mss.index && s.index > broken.index - 40,
    );
    const beforeBrokenOpp = priorOppSwings.filter((s) => s.index < broken.index);
    const betweenOpp = priorOppSwings.filter((s) => s.index > broken.index && s.index < mss.index);

    if (beforeBrokenOpp.length > 0 && betweenOpp.length > 0) {
      const prevExtreme = beforeBrokenOpp[beforeBrokenOpp.length - 1];
      const legSwing = betweenOpp[betweenOpp.length - 1];
      const sweptPriorExtreme = bullish
        ? legSwing.price < prevExtreme.price
        : legSwing.price > prevExtreme.price;

      // Last opposing candle at the broken intervening swing:
      // - Breaker Block (Month 4 L5): entire range [wickLow, wickHigh] of the last opposing candle at the broken swing.
      // - Mitigation Block (Month 4 L4): entire body [bodyLow, bodyHigh] of the last opposing candle at the broken swing.
      const zoneSpan = findConsecutiveOpposingCandles(candles, broken.index, !bullish, 5);
      if (zoneSpan) {
        const geom = sweptPriorExtreme
          ? buildFullRangeGeometry(candles, zoneSpan.endIdx)
          : buildBodyOnlyGeometry(candles, zoneSpan.endIdx);
        let status: ConceptObject["status"] = "active";
        let invalidatedAt: number | undefined;
        for (let j = mss.index + 1; j < candles.length; j++) {
          if (!isClosed(j)) break;
          const cj = candles[j];
          if (bullish && cj.close < geom.low) {
            status = "mitigated";
            invalidatedAt = cj.time + barSec;
            break;
          }
          if (!bullish && cj.close > geom.high) {
            status = "mitigated";
            invalidatedAt = cj.time + barSec;
            break;
          }
        }

        if (sweptPriorExtreme) {
          concepts.push({
            id: `${symbol}:${timeframe}:breaker_block:${geom.startTime}`,
            symbol,
            type: "breaker_block",
            category: "blocks",
            timeframe,
            direction: mss.direction,
            status,
            startTime: geom.startTime,
            endTime: invalidatedAt ?? null,
            confirmedAt: mss.confirmedAt,
            mitigatedAt: invalidatedAt,
            high: geom.high,
            low: geom.low,
            midpoint: geom.mt,
            label: `${tfShort(timeframe)} ${bullish ? "Bull" : "Bear"} Breaker`,
            reason: `Stop run swept prior ${oppKind} followed by ${tfShort(timeframe)} MSS — entire range of last opposing candle at broken swing (highest PD array precedence).`,
            lectureRef: "Month 4 · Lecture 5 / Month 5 · Lecture 7 (Breaker Block)",
            priority: timeframe === "1m" ? 9 : 10,
          });
        } else {
          concepts.push({
            id: `${symbol}:${timeframe}:mitigation_block:${geom.startTime}`,
            symbol,
            type: "mitigation_block",
            category: "blocks",
            timeframe,
            direction: mss.direction,
            status,
            startTime: geom.startTime,
            endTime: invalidatedAt ?? null,
            confirmedAt: mss.confirmedAt,
            mitigatedAt: invalidatedAt,
            high: geom.high,
            low: geom.low,
            midpoint: geom.mt,
            label: `${tfShort(timeframe)} ${bullish ? "Bull" : "Bear"} Mit`,
            reason: `Failure swing (did not sweep prior ${oppKind}) followed by ${tfShort(timeframe)} MSS — entire body of last opposing candle at broken swing.`,
            lectureRef: "Month 4 · Lecture 4 (Mitigation Block)",
            priority: timeframe === "1m" ? 6 : 8,
          });
        }
      }
    }
  }

  return { concepts, reactions };
}

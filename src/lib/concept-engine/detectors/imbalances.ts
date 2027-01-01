/* ------------------------------------------------------------------ */
/*  Tier 2 Detectors: Volume Imbalance, Liquidity Void &               */
/*  Daily-Only Suspension Block (strictly zero-lookahead)              */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "../config";
import { tfDurationSec, tradingDaysBetween } from "../timezone";
import type {
  ConceptObject,
  ConceptStatus,
  ConceptTimeframe,
  ReactionEvent,
  SuspensionVoidBounds,
} from "../types";

export interface ImbalanceDetectionResult {
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
}

function tfTag(tf: ConceptTimeframe): string {
  return tf.toUpperCase();
}

function bodyTop(c: CandleData): number {
  return Math.max(c.open, c.close);
}

function bodyBot(c: CandleData): number {
  return Math.min(c.open, c.close);
}

interface GapPocket {
  direction: "bullish" | "bearish";
  high: number;
  low: number;
  kind: "vi" | "gap";
}

/**
 * Check if adjacent candles (prev, next) leave a price gap or Volume Imbalance
 * (body-to-body separation) >= minGap.
 */
function detectAdjacentGap(prev: CandleData, next: CandleData, minGap: number): GapPocket | null {
  const prevTop = bodyTop(prev);
  const prevBot = bodyBot(prev);
  const nextTop = bodyTop(next);
  const nextBot = bodyBot(next);

  // Full wick-to-wick price gap up
  if (next.low - prev.high >= minGap) {
    return { direction: "bullish", low: prev.high, high: next.low, kind: "gap" };
  }
  // Full wick-to-wick price gap down
  if (prev.low - next.high >= minGap) {
    return { direction: "bearish", low: next.high, high: prev.low, kind: "gap" };
  }
  // Volume Imbalance up (body-to-body gap upward, wicks may overlap)
  if (nextBot - prevTop >= minGap) {
    return { direction: "bullish", low: prevTop, high: nextBot, kind: "vi" };
  }
  // Volume Imbalance down (body-to-body gap downward, wicks may overlap)
  if (prevBot - nextTop >= minGap) {
    return { direction: "bearish", low: nextTop, high: prevBot, kind: "vi" };
  }
  return null;
}

/**
 * Detect Volume Imbalances and Liquidity Voids on any timeframe, and
 * Suspension Blocks strictly on the Daily (1D) timeframe only.
 * Zero lookahead: every object is confirmed only after the bar completing its pattern
 * has closed (`confirmedAt <= replayTime`), and lifecycle scans never exceed `candles.length`.
 */
export function detectImbalancesAndSuspensionBlocks(
  symbol: string,
  timeframe: ConceptTimeframe,
  candles: readonly CandleData[],
  replayTime: number,
  tickSize: number,
  atrSeries: readonly number[],
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ImbalanceDetectionResult {
  const concepts: ConceptObject[] = [];
  const reactions: ReactionEvent[] = [];
  if (candles.length < 2) return { concepts, reactions };

  const barSec = tfDurationSec(timeframe);
  const isClosed = (idx: number) =>
    idx < candles.length - 1 || candles[idx].time + barSec <= replayTime;

  const isLtf = timeframe === "1m" || timeframe === "5m";
  const minViGapAt = (idx: number) =>
    timeframe === "1m"
      ? Math.max(tickSize * config.volumeImbalanceMinTicks1m, 1e-6)
      : Math.max((atrSeries[idx] || tickSize) * config.volumeImbalanceMinAtrHtf, tickSize);

  /* ---------------------------------------------------------------- */
  /*  1. Volume Imbalances (adjacent body-to-body separation)          */
  /* ---------------------------------------------------------------- */
  const adjacentGaps: Array<GapPocket | null> = new Array(candles.length).fill(null);

  for (let i = 1; i < candles.length; i++) {
    const gap = detectAdjacentGap(candles[i - 1], candles[i], minViGapAt(i));
    adjacentGaps[i] = gap;
    if (!gap || !isClosed(i)) continue;

    const mid = (gap.high + gap.low) / 2;
    let status: ConceptStatus = "active";
    let endTime: number | null = null;
    let mitigatedAt: number | undefined;
    let ceTouched = false;

    for (let j = i + 1; j < candles.length; j++) {
      if (!isClosed(j)) break;
      const c = candles[j];
      if (!ceTouched && c.low <= mid && c.high >= mid) {
        ceTouched = true;
        if (status === "active") status = "touched";
      }
      // Mitigated when a candle body closes fully through the distal edge
      const closedThrough =
        gap.direction === "bullish" ? c.close < gap.low : c.close > gap.high;
      if (closedThrough) {
        status = "mitigated";
        endTime = c.time + barSec;
        mitigatedAt = c.time + barSec;
        break;
      }
    }

    concepts.push({
      id: `${symbol}:${timeframe}:volume_imbalance:${candles[i].time}`,
      symbol,
      type: "volume_imbalance",
      category: "fvg",
      timeframe,
      direction: gap.direction,
      status,
      startTime: candles[i - 1].time,
      endTime,
      confirmedAt: candles[i].time + barSec,
      mitigatedAt,
      high: gap.high,
      low: gap.low,
      midpoint: mid,
      label: `${tfTag(timeframe)} VI`,
      reason: `${gap.direction === "bullish" ? "Bullish" : "Bearish"} body-to-body gap with no overlapping open/close bodies`,
      lectureRef: "Core Content Month 4 — Volume Imbalance",
      priority: isLtf ? 4 : 6,
    });
  }

  /* ---------------------------------------------------------------- */
  /*  2. Liquidity Voids (rapid 1-sided unfilled displacement range)   */
  /* ---------------------------------------------------------------- */
  let voidSkipUntil = 0;
  for (let i = 2; i < candles.length; i++) {
    if (!isClosed(i)) break;
    if (i <= voidSkipUntil) continue;
    const atr = atrSeries[i] || 0;
    if (atr <= 0) continue;

    // Look for 2 or 3 consecutive strong same-direction displacement bars
    let runLen = 0;
    const dir = candles[i].close > candles[i].open ? "bullish" : candles[i].close < candles[i].open ? "bearish" : null;
    if (!dir) continue;

    for (let k = 0; k < 3 && i - k >= 0; k++) {
      const c = candles[i - k];
      const cBody = Math.abs(c.close - c.open);
      const cRange = Math.max(c.high - c.low, 1e-9);
      const sameDir = dir === "bullish" ? c.close > c.open : c.close < c.open;
      if (!sameDir || cBody / cRange < 0.62) break;
      runLen++;
    }
    if (runLen < 2) continue;

    const startIdx = i - runLen + 1;
    const voidLow = dir === "bullish" ? candles[startIdx].open : candles[i].close;
    const voidHigh = dir === "bullish" ? candles[i].close : candles[startIdx].open;
    const span = voidHigh - voidLow;
    if (span < atr * config.liquidityVoidMinAtr) continue;

    const mid = (voidHigh + voidLow) / 2;
    let status: ConceptStatus = "active";
    let endTime: number | null = null;
    let mitigatedAt: number | undefined;

    for (let j = i + 1; j < candles.length; j++) {
      if (!isClosed(j)) break;
      const c = candles[j];
      if (status === "active" && c.low <= mid && c.high >= mid) {
        status = "touched";
      }
      const filled = dir === "bullish" ? c.close <= voidLow : c.close >= voidHigh;
      if (filled) {
        status = "mitigated";
        endTime = c.time + barSec;
        mitigatedAt = c.time + barSec;
        break;
      }
    }

    concepts.push({
      id: `${symbol}:${timeframe}:liquidity_void:${candles[startIdx].time}`,
      symbol,
      type: "liquidity_void",
      category: "fvg",
      timeframe,
      direction: dir,
      status,
      startTime: candles[startIdx].time,
      endTime,
      confirmedAt: candles[i].time + barSec,
      mitigatedAt,
      high: voidHigh,
      low: voidLow,
      midpoint: mid,
      label: `${tfTag(timeframe)} Void`,
      reason: `${runLen}-bar one-sided ${dir} displacement (${(span / atr).toFixed(1)}× ATR) leaving an unfilled liquidity void`,
      lectureRef: "Core Content Month 4 — Liquidity Voids",
      priority: isLtf ? 5 : 7,
    });
    voidSkipUntil = i + 1;
  }

  /* ---------------------------------------------------------------- */
  /*  3. Suspension Blocks (Daily-ONLY user mentor rule)               */
  /*     Daily candle (or 1-2 day cluster) sitting between a void/gap  */
  /*     BELOW it and a void/gap ABOVE it. Strict zero lookahead:      */
  /*     appears only after the completing Daily candle has closed.    */
  /*     Carried forward onto lower timeframes with dynamic age label. */
  /* ---------------------------------------------------------------- */
  if (timeframe === "1D") {
    const DAY_SEC = 86_400;
    const maxCluster = Math.max(1, config.suspensionClusterMaxCandles);
    const usedClusterEnd = new Set<number>();

    for (let s = 1; s < candles.length - 1; s++) {
      const leftGap = adjacentGaps[s];
      if (!leftGap) continue;

      for (let len = 1; len <= maxCluster; len++) {
        const e = s + len - 1;
        if (e + 1 >= candles.length) break;
        if (usedClusterEnd.has(e)) continue;

        const rightGap = adjacentGaps[e + 1];
        if (!rightGap) continue;

        // Cluster bounds
        let cHigh = -Infinity;
        let cLow = Infinity;
        for (let k = s; k <= e; k++) {
          if (candles[k].high > cHigh) cHigh = candles[k].high;
          if (candles[k].low < cLow) cLow = candles[k].low;
        }
        const cMid = (cHigh + cLow) / 2;

        // Verify one void sits BELOW the cluster midpoint and the other sits ABOVE it
        const leftMid = (leftGap.high + leftGap.low) / 2;
        const rightMid = (rightGap.high + rightGap.low) / 2;
        const isBullishSuspended =
          leftGap.direction === "bullish" && rightGap.direction === "bullish" && leftMid < cMid && rightMid > cMid;
        const isBearishSuspended =
          leftGap.direction === "bearish" && rightGap.direction === "bearish" && leftMid > cMid && rightMid < cMid;

        if (!isBullishSuspended && !isBearishSuspended) continue;

        const direction = isBullishSuspended ? "bullish" : "bearish";
        const upperVoid = isBullishSuspended
          ? { high: rightGap.high, low: rightGap.low }
          : { high: leftGap.high, low: leftGap.low };
        const lowerVoid = isBullishSuspended
          ? { high: leftGap.high, low: leftGap.low }
          : { high: rightGap.high, low: rightGap.low };
        const suspensionVoids: SuspensionVoidBounds = { upper: upperVoid, lower: lowerVoid };

        const id = `${symbol}:1D:suspension_block:${candles[s].time}`;
        // Zero lookahead: completing Daily candle (e + 1) must be closed
        const confirmedAt =
          e + 2 < candles.length ? candles[e + 2].time : candles[e + 1].time + DAY_SEC;
        if (confirmedAt > replayTime) continue;

        let status: ConceptStatus = "active";
        let endTime: number | null = null;
        let mitigatedAt: number | undefined;
        let hitHigh = false;
        let hitLow = false;
        let hitMid = false;

        for (let j = e + 2; j < candles.length; j++) {
          const c = candles[j];
          if (c.time > replayTime) break;

          const barCloseTime = j + 1 < candles.length ? candles[j + 1].time : c.time + DAY_SEC;
          const barClosed = barCloseTime <= replayTime;

          // Invalidation: completed Daily candle body closes fully through the block
          const bodyClosedThrough =
            direction === "bullish" ? c.close < cLow : c.close > cHigh;
          if (barClosed && bodyClosedThrough) {
            status = "mitigated";
            endTime = barCloseTime;
            mitigatedAt = barCloseTime;
            reactions.push({
              id: `${id}:inv:${barCloseTime}`,
              conceptId: id,
              symbol,
              time: barCloseTime,
              price: c.close,
              kind: "invalidation",
              headline: `Daily Suspension Block invalidated`,
              detail: `A completed Daily candle body closed through the Daily Suspension Block (${direction === "bullish" ? "below" : "above"} ${direction === "bullish" ? cLow.toFixed(2) : cHigh.toFixed(2)}).`,
              confluenceIds: [id],
            });
            break;
          }

          // Log reactions at high, low, and 50% midpoint on later return
          if (!hitMid && c.low <= cMid && c.high >= cMid) {
            hitMid = true;
            if (status === "active") status = "touched";
            reactions.push({
              id: `${id}:mid:${c.time}`,
              conceptId: id,
              symbol,
              time: c.time,
              price: cMid,
              kind: "ce_respect",
              headline: `Price tapped Daily Suspension Block 50%`,
              detail: `Price returned into the Daily Suspension Block and reacted at its 50% midpoint (${cMid.toFixed(2)}).`,
              confluenceIds: [id],
            });
          } else if (!hitHigh && direction === "bullish" && c.low <= cHigh && c.high >= cHigh && c.close >= cMid) {
            hitHigh = true;
            if (status === "active") status = "touched";
            reactions.push({
              id: `${id}:high:${c.time}`,
              conceptId: id,
              symbol,
              time: c.time,
              price: cHigh,
              kind: "tap",
              headline: `Price tested Daily Suspension Block high`,
              detail: `Price returned to the upper edge of the Daily Suspension Block (${cHigh.toFixed(2)}) and held.`,
              confluenceIds: [id],
            });
          } else if (!hitLow && direction === "bearish" && c.high >= cLow && c.low <= cLow && c.close <= cMid) {
            hitLow = true;
            if (status === "active") status = "touched";
            reactions.push({
              id: `${id}:low:${c.time}`,
              conceptId: id,
              symbol,
              time: c.time,
              price: cLow,
              kind: "tap",
              headline: `Price tested Daily Suspension Block low`,
              detail: `Price returned to the lower edge of the Daily Suspension Block (${cLow.toFixed(2)}) and held.`,
              confluenceIds: [id],
            });
          }
        }

        const ageDays = tradingDaysBetween(candles[s].time, replayTime);
        const label = ageDays > 0 ? `Daily Suspension Block, ${ageDays}d old` : "Daily Suspension Block";

        concepts.push({
          id,
          symbol,
          type: "suspension_block",
          category: "blocks",
          timeframe: "1D",
          direction,
          status,
          startTime: candles[s].time,
          endTime,
          confirmedAt,
          mitigatedAt,
          high: cHigh,
          low: cLow,
          midpoint: cMid,
          ageTradingDays: ageDays,
          suspensionVoids,
          label,
          reason: `${len}-day ${direction} Daily cluster suspended between a void below (${lowerVoid.low.toFixed(2)}–${lowerVoid.high.toFixed(2)}) and a void above (${upperVoid.low.toFixed(2)}–${upperVoid.high.toFixed(2)})`,
          lectureRef: "Mentor Rule — Daily Suspension Block (Void-Bounded Daily Candle)",
          priority: 9,
        });

        usedClusterEnd.add(e);
        break;
      }
    }
  }

  return { concepts, reactions };
}

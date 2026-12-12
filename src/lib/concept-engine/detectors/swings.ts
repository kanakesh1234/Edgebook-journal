/* ------------------------------------------------------------------ */
/*  Tier 1 Detector: Swings (STH/STL/ITH/ITL), Displacement, MSS,      */
/*  Dealing Range (EQ/Premium/Discount) & OTE (62%-79%, 70.5%)         */
/*  Strictly zero-lookahead: every swing confirms on close of bar i+1. */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "../config";
import { tfDurationSec } from "../timezone";
import type { ConceptObject, ConceptTimeframe } from "../types";

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: "high" | "low";
  confirmedAt: number;
  confirmedIndex: number;
  sweptAt?: number;
  sweptIndex?: number;
  isIntermediate?: boolean;
}

export interface MssEvent {
  index: number;
  time: number;
  confirmedAt: number;
  direction: "bullish" | "bearish";
  brokenSwing: SwingPoint;
  breakCandle: CandleData;
  isDisplacement: boolean;
}

export interface StructureResult {
  swings: SwingPoint[];
  mssEvents: MssEvent[];
  concepts: ConceptObject[];
  atrSeries: number[];
  medianBodySeries: number[];
}

/** Rolling ATR(period) using strictly past bars [0..i]. */
export function computeAtrSeries(candles: readonly CandleData[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(0);
  if (candles.length === 0) return out;
  let trSum = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const pc = i > 0 ? candles[i - 1].close : c.open;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    if (i < period) {
      trSum += tr;
      out[i] = trSum / (i + 1);
    } else {
      out[i] = (out[i - 1] * (period - 1) + tr) / period;
    }
  }
  return out;
}

/** Rolling median body size over the last `period` closed bars [i-period..i-1]. */
export function computeMedianBodySeries(candles: readonly CandleData[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(0);
  const bodies = candles.map((c) => Math.abs(c.close - c.open));
  for (let i = 0; i < candles.length; i++) {
    const start = Math.max(0, i - period);
    const slice = bodies.slice(start, Math.max(start + 1, i));
    slice.sort((a, b) => a - b);
    out[i] = slice[Math.floor(slice.length / 2)] ?? 0;
  }
  return out;
}

function tfShort(tf: ConceptTimeframe): string {
  return tf === "1D" ? "1D" : tf === "1W" ? "1W" : tf.toUpperCase();
}

export function detectSwingsAndStructure(
  symbol: string,
  timeframe: ConceptTimeframe,
  candles: readonly CandleData[],
  replayTime: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): StructureResult {
  const barSec = tfDurationSec(timeframe);
  const atrSeries = computeAtrSeries(candles, 14);
  const medianBodySeries = computeMedianBodySeries(candles, 14);

  const swings: SwingPoint[] = [];
  const highs: SwingPoint[] = [];
  const lows: SwingPoint[] = [];
  const mssEvents: MssEvent[] = [];
  const concepts: ConceptObject[] = [];

  // Only inspect closed candles (a bar at index i is closed if i < candles.length - 1
  // OR its close time <= replayTime).
  const isClosed = (idx: number) =>
    idx < candles.length - 1 || candles[idx].time + barSec <= replayTime;

  let lastUnbrokenHigh: SwingPoint | null = null;
  let lastUnbrokenLow: SwingPoint | null = null;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!isClosed(i)) break;
    const barCloseTime = c.time + barSec;

    // 1. Check if current candle i confirms a 3-bar swing at i - 1
    if (i >= 2) {
      const left = candles[i - 2];
      const mid = candles[i - 1];
      const right = c;

      if (mid.high > left.high && mid.high >= right.high && mid.high > right.high) {
        const sp: SwingPoint = {
          index: i - 1,
          time: mid.time,
          price: mid.high,
          kind: "high",
          confirmedAt: barCloseTime,
          confirmedIndex: i,
        };
        swings.push(sp);
        highs.push(sp);
        lastUnbrokenHigh = sp;

        // Check ITH promotion on the previous STH (highs[len-2])
        if (highs.length >= 3) {
          const h1 = highs[highs.length - 3];
          const h2 = highs[highs.length - 2];
          const h3 = highs[highs.length - 1];
          if (h2.price > h1.price && h2.price > h3.price && !h2.isIntermediate) {
            h2.isIntermediate = true;
            concepts.push({
              id: `${symbol}:${timeframe}:ith:${h2.time}`,
              symbol,
              type: "ith",
              category: "structure",
              timeframe,
              direction: "bearish",
              status: h2.sweptAt ? "swept" : "active",
              startTime: h2.time,
              endTime: h2.sweptAt ?? null,
              confirmedAt: barCloseTime,
              mitigatedAt: h2.sweptAt,
              high: h2.price,
              low: h2.price,
              label: `${tfShort(timeframe)} ITH`,
              reason: `Intermediate-Term High flanked by lower STHs on both sides.`,
              lectureRef: "Month 5 · Lecture 4 (Larry Williams Swing Hierarchy)",
              priority: timeframe === "1m" ? 4 : 6,
            });
          }
        }
      }

      if (mid.low < left.low && mid.low < right.low) {
        const sp: SwingPoint = {
          index: i - 1,
          time: mid.time,
          price: mid.low,
          kind: "low",
          confirmedAt: barCloseTime,
          confirmedIndex: i,
        };
        swings.push(sp);
        lows.push(sp);
        lastUnbrokenLow = sp;

        // Check ITL promotion on the previous STL
        if (lows.length >= 3) {
          const l1 = lows[lows.length - 3];
          const l2 = lows[lows.length - 2];
          const l3 = lows[lows.length - 1];
          if (l2.price < l1.price && l2.price < l3.price && !l2.isIntermediate) {
            l2.isIntermediate = true;
            concepts.push({
              id: `${symbol}:${timeframe}:itl:${l2.time}`,
              symbol,
              type: "itl",
              category: "structure",
              timeframe,
              direction: "bullish",
              status: l2.sweptAt ? "swept" : "active",
              startTime: l2.time,
              endTime: l2.sweptAt ?? null,
              confirmedAt: barCloseTime,
              mitigatedAt: l2.sweptAt,
              high: l2.price,
              low: l2.price,
              label: `${tfShort(timeframe)} ITL`,
              reason: `Intermediate-Term Low flanked by higher STLs on both sides.`,
              lectureRef: "Month 5 · Lecture 4 (Larry Williams Swing Hierarchy)",
              priority: timeframe === "1m" ? 4 : 6,
            });
          }
        }
      }
    }

    // 2. Mark swept swings (strictly using bar i, no future data)
    for (const h of highs) {
      if (h.sweptAt === undefined && h.confirmedIndex <= i && c.high > h.price) {
        h.sweptAt = c.time;
        h.sweptIndex = i;
      }
    }
    for (const l of lows) {
      if (l.sweptAt === undefined && l.confirmedIndex <= i && c.low < l.price) {
        l.sweptAt = c.time;
        l.sweptIndex = i;
      }
    }

    // 3. Displacement check on bar i
    const body = Math.abs(c.close - c.open);
    const range = Math.max(1e-9, c.high - c.low);
    const medBody = medianBodySeries[i] || body;
    const isDisplacement =
      medBody > 0 &&
      body >= config.displacementBodyMultiple * medBody &&
      body / range >= config.displacementBodyRatio;

    // 4. Market Structure Shift (MSS): body close beyond last unbroken STH/STL
    // On 1m/5m, only emit visual MSS markers when backed by displacement to avoid pre-open chop spam.
    const isLtf = timeframe === "1m" || timeframe === "5m";
    if (lastUnbrokenHigh && lastUnbrokenHigh.confirmedIndex <= i && c.close > lastUnbrokenHigh.price) {
      const mss: MssEvent = {
        index: i,
        time: c.time,
        confirmedAt: barCloseTime,
        direction: "bullish",
        brokenSwing: lastUnbrokenHigh,
        breakCandle: c,
        isDisplacement,
      };
      mssEvents.push(mss);
      if (!isLtf || isDisplacement) {
        concepts.push({
          id: `${symbol}:${timeframe}:mss:bull:${c.time}`,
          symbol,
          type: "mss",
          category: "structure",
          timeframe,
          direction: "bullish",
          status: "active",
          startTime: lastUnbrokenHigh.time,
          endTime: c.time,
          confirmedAt: barCloseTime,
          high: lastUnbrokenHigh.price,
          low: lastUnbrokenHigh.price,
          label: `${tfShort(timeframe)} MSS ↑`,
          reason: isDisplacement
            ? `Bullish displacement candle closed above prior ${tfShort(timeframe)} swing high.`
            : `Candle body closed above prior ${tfShort(timeframe)} swing high.`,
          lectureRef: "Month 1 · Lecture 2 / Month 4 · Lecture 3 (Market Structure & Displacement)",
          priority: isDisplacement ? 7 : 5,
        });
      }
      lastUnbrokenHigh = null;
    }

    if (lastUnbrokenLow && lastUnbrokenLow.confirmedIndex <= i && c.close < lastUnbrokenLow.price) {
      const mss: MssEvent = {
        index: i,
        time: c.time,
        confirmedAt: barCloseTime,
        direction: "bearish",
        brokenSwing: lastUnbrokenLow,
        breakCandle: c,
        isDisplacement,
      };
      mssEvents.push(mss);
      if (!isLtf || isDisplacement) {
        concepts.push({
          id: `${symbol}:${timeframe}:mss:bear:${c.time}`,
          symbol,
          type: "mss",
          category: "structure",
          timeframe,
          direction: "bearish",
          status: "active",
          startTime: lastUnbrokenLow.time,
          endTime: c.time,
          confirmedAt: barCloseTime,
          high: lastUnbrokenLow.price,
          low: lastUnbrokenLow.price,
          label: `${tfShort(timeframe)} MSS ↓`,
          reason: isDisplacement
            ? `Bearish displacement candle closed below prior ${tfShort(timeframe)} swing low.`
            : `Candle body closed below prior ${tfShort(timeframe)} swing low.`,
          lectureRef: "Month 1 · Lecture 2 / Month 4 · Lecture 3 (Market Structure & Displacement)",
          priority: isDisplacement ? 7 : 5,
        });
      }
      lastUnbrokenLow = null;
    }
  }

  // 5. Active Dealing Range & OTE (62% / 70.5% / 79%) from latest confirmed swing pair
  const latestHigh = highs[highs.length - 1];
  const latestLow = lows[lows.length - 1];
  if (latestHigh && latestLow && latestHigh.price > latestLow.price) {
    const drConfirmedAt = Math.max(latestHigh.confirmedAt, latestLow.confirmedAt);
    const drStart = Math.min(latestHigh.time, latestLow.time);
    const span = latestHigh.price - latestLow.price;
    const eq = (latestHigh.price + latestLow.price) / 2;
    const bullishImpulse = latestHigh.time > latestLow.time;

    const ote62 = bullishImpulse ? latestHigh.price - span * 0.62 : latestLow.price + span * 0.62;
    const ote705 = bullishImpulse ? latestHigh.price - span * 0.705 : latestLow.price + span * 0.705;
    const ote79 = bullishImpulse ? latestHigh.price - span * 0.79 : latestLow.price + span * 0.79;

    concepts.push({
      id: `${symbol}:${timeframe}:dealing_range:${drStart}`,
      symbol,
      type: "dealing_range",
      category: "structure",
      timeframe,
      direction: bullishImpulse ? "bullish" : "bearish",
      status: "active",
      startTime: drStart,
      endTime: null,
      confirmedAt: drConfirmedAt,
      high: latestHigh.price,
      low: latestLow.price,
      midpoint: eq,
      levels: [
        { label: "EQ 50%", price: eq },
        { label: "OTE 62%", price: ote62 },
        { label: "OTE 70.5%", price: ote705 },
        { label: "OTE 79%", price: ote79 },
      ],
      label: `${tfShort(timeframe)} Range`,
      reason: `Active ${tfShort(timeframe)} dealing range with 50% Equilibrium and 62%–79% OTE zone.`,
      lectureRef: "Core SMC Lecture / Month 2 · Lecture 2 (Dealing Range & OTE)",
      priority: timeframe === "1m" ? 2 : 5,
    });
  }

  // Sync swept status on any emitted ITH/ITL concepts
  for (const concept of concepts) {
    if (concept.type === "ith" || concept.type === "itl") {
      const sp = swings.find((s) => s.time === concept.startTime && s.price === concept.high);
      if (sp?.sweptAt !== undefined) {
        concept.status = "swept";
        concept.endTime = sp.sweptAt;
        concept.mitigatedAt = sp.sweptAt;
      }
    }
  }

  return { swings, mssEvents, concepts, atrSeries, medianBodySeries };
}

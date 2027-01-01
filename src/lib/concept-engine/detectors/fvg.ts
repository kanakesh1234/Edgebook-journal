/* ------------------------------------------------------------------ */
/*  Tier 1 Detector: Fair Value Gaps (BISI / SIBI), CE (50%), IFVG,    */
/*  and First Presented FVG (FPFVG) with 1m liquidity qualification    */
/*  and multi-day carry-forward age labels ("Mon FPFVG, 3d old").      */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "../config";
import { formatCarryAgeLabel, tfDurationSec, toNyWallClock } from "../timezone";
import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "../types";
import type { SwingPoint } from "./swings";

function tfShort(tf: ConceptTimeframe): string {
  return tf === "1D" ? "1D" : tf === "1W" ? "1W" : tf.toUpperCase();
}

export interface FvgDetectionResult {
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
}

export function detectFvgs(
  symbol: string,
  timeframe: ConceptTimeframe,
  candles: readonly CandleData[],
  replayTime: number,
  tickSize: number,
  atrSeries: readonly number[],
  swings1m?: readonly SwingPoint[],
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): FvgDetectionResult {
  const concepts: ConceptObject[] = [];
  const reactions: ReactionEvent[] = [];
  if (candles.length < 3) return { concepts, reactions };

  const barSec = tfDurationSec(timeframe);
  const isClosed = (idx: number) =>
    idx < candles.length - 1 || candles[idx].time + barSec <= replayTime;

  // Track which NY days already have their First Presented FVG on 1m
  const fpfvgDayClaimed = new Set<string>();

  for (let i = 2; i < candles.length; i++) {
    if (!isClosed(i)) break;
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];

    const atr = atrSeries[i] || tickSize * 10;
    const minGap = timeframe === "1m"
      ? tickSize * config.fvgMinTicks1m
      : Math.max(tickSize * 2, atr * config.fvgMinAtrHtf);

    const isBisi = c3.low - c1.high >= minGap;
    const isSibi = c1.low - c3.high >= minGap;
    if (!isBisi && !isSibi) continue;

    const high = isBisi ? c3.low : c1.low;
    const low = isBisi ? c1.high : c3.high;
    const ce = (high + low) / 2;
    const direction = isBisi ? "bullish" : "bearish";
    const confirmedAt = c3.time + barSec;

    // Check if this 1m FVG is the First Presented FVG after 09:30 ET
    let isFpfvg = false;
    let fpfvgQualified = true;
    if (timeframe === "1m") {
      const wc2 = toNyWallClock(c2.time);
      const wc3 = toNyWallClock(c3.time);
      const afterOpen = wc2.minutesOfDay >= 9 * 60 + 30 || wc3.minutesOfDay >= 9 * 60 + 30;
      const beforeClose = wc3.minutesOfDay < 16 * 60;
      if (afterOpen && beforeClose && !fpfvgDayClaimed.has(wc3.dayKey)) {
        fpfvgDayClaimed.add(wc3.dayKey);
        isFpfvg = true;

        // Qualification rule: displacement candle (c2, or impulse c1..c3) must sweep
        // nearby 1m swing liquidity (any confirmed STH/STL within lookback bars)
        fpfvgQualified = false;
        if (swings1m && swings1m.length > 0) {
          const minIdx = Math.max(0, i - 1 - config.fpfvgLiquidityLookbackBars);
          const impulseHigh = Math.max(c1.high, c2.high, c3.high);
          const impulseLow = Math.min(c1.low, c2.low, c3.low);
          for (const sp of swings1m) {
            if (sp.confirmedIndex > i - 1) continue; // strictly knowable prior to c2/c3
            if (sp.index < minIdx) continue;
            if (sp.sweptIndex !== undefined && sp.sweptIndex < i - 2) continue;
            if (sp.kind === "high" && impulseHigh > sp.price) {
              fpfvgQualified = true;
              break;
            }
            if (sp.kind === "low" && impulseLow < sp.price) {
              fpfvgQualified = true;
              break;
            }
          }
        }
      }
    }

    // Lifecycle scan strictly forward up to closed bars <= replayTime:
    // FVG stays active until a candle BODY closes through the distal edge -> flips to IFVG.
    // Log CE touches as reactions.
    let status: ConceptObject["status"] = "active";
    let invertedAt: number | undefined;
    let ceLogged = false;

    for (let j = i + 1; j < candles.length; j++) {
      if (!isClosed(j)) break;
      const cj = candles[j];

      // Body close through distal edge -> invert to IFVG
      if (isBisi && cj.close < low) {
        status = "inverted";
        invertedAt = cj.time + barSec;
        break;
      }
      if (isSibi && cj.close > high) {
        status = "inverted";
        invertedAt = cj.time + barSec;
        break;
      }

      // Check CE touch & respect (wick touches CE, body closes on respecting side)
      const touchesCe = cj.low <= ce && cj.high >= ce;
      const respectsCe = isBisi ? cj.close >= ce : cj.close <= ce;
      if (touchesCe && respectsCe && !ceLogged) {
        ceLogged = true;
        status = "touched";
        const baseName = isFpfvg
          ? formatCarryAgeLabel("FPFVG", c1.time, cj.time).label
          : `${tfShort(timeframe)} ${isBisi ? "BISI" : "SIBI"}`;
        reactions.push({
          id: `${symbol}:${timeframe}:ce:${c1.time}:${cj.time}`,
          conceptId: `${symbol}:${timeframe}:${isFpfvg ? "fpfvg" : isBisi ? "bisi" : "sibi"}:${c1.time}`,
          symbol,
          time: cj.time,
          price: ce,
          kind: "ce_respect",
          headline: `Respected ${baseName} CE (50%)`,
          detail: `Price tapped the 50% Consequent Encroachment of ${baseName} and closed back on the ${direction} side.`,
          confluenceIds: [],
        });
      }
    }

    if (isFpfvg) {
      const { label: ageLabel, ageTradingDays } = formatCarryAgeLabel("FPFVG", c1.time, replayTime);
      if (ageTradingDays > config.fpfvgMaxCarryDays) continue;

      const fpfvgLabel = fpfvgQualified ? ageLabel : `${ageLabel} (unqual)`;
      const fpfvgId = `${symbol}:1m:fpfvg:${c1.time}`;

      concepts.push({
        id: fpfvgId,
        symbol,
        type: "fpfvg",
        category: "fvg",
        timeframe: "1m",
        direction,
        status,
        startTime: c1.time,
        endTime: invertedAt ?? null,
        confirmedAt,
        mitigatedAt: invertedAt,
        high,
        low,
        midpoint: ce,
        qualified: fpfvgQualified,
        ageTradingDays,
        label: fpfvgLabel,
        reason: fpfvgQualified
          ? `First 1m FVG after 09:30 ET open; displacement swept nearby 1m liquidity.`
          : `First 1m FVG after 09:30 ET open (unqualified: no nearby 1m liquidity swept).`,
        lectureRef: "Confirmed NY 9:30 Open Model (FPFVG)",
        priority: fpfvgQualified ? 9 : 4,
      });

      // When body closes through distal edge, flip to IFVG carrying age label forward
      if (invertedAt !== undefined) {
        const flippedDir = isBisi ? "bearish" : "bullish";
        concepts.push({
          id: `${symbol}:1m:ifvg:fpfvg:${c1.time}`,
          symbol,
          type: "ifvg",
          category: "fvg",
          timeframe: "1m",
          direction: flippedDir,
          status: "active",
          startTime: invertedAt,
          endTime: null,
          confirmedAt: invertedAt,
          high,
          low,
          midpoint: ce,
          qualified: fpfvgQualified,
          ageTradingDays,
          label: `${ageLabel} IFVG`,
          reason: `${ageLabel} distal edge was closed through — flipped to ${flippedDir} IFVG.`,
          lectureRef: "Core SMC Lecture / Confirmed NY Open Model (FPFVG → IFVG)",
          originConceptId: fpfvgId,
          priority: fpfvgQualified ? 8 : 3,
        });
      }
      continue;
    }

    // Standard BISI / SIBI
    const type = isBisi ? "bisi" : "sibi";
    const id = `${symbol}:${timeframe}:${type}:${c1.time}`;
    concepts.push({
      id,
      symbol,
      type,
      category: "fvg",
      timeframe,
      direction,
      status,
      startTime: c1.time,
      endTime: invertedAt ?? null,
      confirmedAt,
      mitigatedAt: invertedAt,
      high,
      low,
      midpoint: ce,
      label: `${tfShort(timeframe)} ${isBisi ? "BISI" : "SIBI"}`,
      reason: isBisi
        ? `3-candle bullish Fair Value Gap (BISI) with 50% CE at ${ce.toFixed(2)}.`
        : `3-candle bearish Fair Value Gap (SIBI) with 50% CE at ${ce.toFixed(2)}.`,
      lectureRef: "Core SMC Lecture / Month 4 · Lecture 12 (Fair Value Gaps)",
      priority: timeframe === "1m" ? 5 : timeframe === "1W" || timeframe === "1D" ? 9 : 7,
    });

    if (invertedAt !== undefined) {
      const flippedDir = isBisi ? "bearish" : "bullish";
      concepts.push({
        id: `${symbol}:${timeframe}:ifvg:${c1.time}`,
        symbol,
        type: "ifvg",
        category: "fvg",
        timeframe,
        direction: flippedDir,
        status: "active",
        startTime: invertedAt,
        endTime: null,
        confirmedAt: invertedAt,
        high,
        low,
        midpoint: ce,
        label: `${tfShort(timeframe)} IFVG`,
        reason: `Candle body closed through ${tfShort(timeframe)} ${isBisi ? "BISI" : "SIBI"} distal edge, inverting polarity to ${flippedDir}.`,
        lectureRef: "Core SMC Lecture (Inversion Fair Value Gap)",
        originConceptId: id,
        priority: timeframe === "1m" ? 4 : 6,
      });
    }
  }

  return { concepts, reactions };
}

/* ------------------------------------------------------------------ */
/*  Tier 1 Detector: Liquidity Pools & Key Session/Reference Levels    */
/*  BSL/SSL, EQH/EQL, PDH/PDL, PWH/PWL, PDC (16:00 ET),                */
/*  RTH ORG Gap (16:00 -> 09:30 ET + 50% CE), NY H/L (09:30-16:00),    */
/*  Asia H/L, London H/L, Midnight NY Open (00:00 ET).                 */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, isIndexFuturesSymbol, type ConceptEngineConfig } from "../config";
import { formatCarryAgeLabel, tfDurationSec, toNyWallClock } from "../timezone";
import type { ConceptObject, ConceptTimeframe } from "../types";
import type { SwingPoint } from "./swings";

function tfShort(tf: ConceptTimeframe): string {
  return tf === "1D" ? "1D" : tf === "1W" ? "1W" : tf.toUpperCase();
}

/** Detect BSL/SSL and Equal Highs/Lows (EQH/EQL) from confirmed swings on timeframe T. */
export function detectSwingLiquidity(
  symbol: string,
  timeframe: ConceptTimeframe,
  candles: readonly CandleData[],
  swings: readonly SwingPoint[],
  atrSeries: readonly number[],
  tickSize: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ConceptObject[] {
  const concepts: ConceptObject[] = [];
  const highs = swings.filter((s) => s.kind === "high");
  const lows = swings.filter((s) => s.kind === "low");

  // 1. Equal Highs (EQH) & Equal Lows (EQL)
  const pairedHighs = new Set<number>();
  for (let i = 0; i < highs.length; i++) {
    const a = highs[i];
    if (pairedHighs.has(a.index)) continue;
    for (let j = i + 1; j < highs.length; j++) {
      const b = highs[j];
      const barDiff = b.index - a.index;
      if (barDiff < config.equalLevelMinBars) continue;
      if (barDiff > config.equalLevelMaxBars) break;
      // Ensure swing `a` wasn't already swept well before `b`
      if (a.sweptIndex !== undefined && a.sweptIndex < b.index - 1) break;

      const atr = atrSeries[b.index] || tickSize * 8;
      const tol = Math.max(config.equalLevelAtrTolerance * atr, tickSize * 2);
      if (Math.abs(b.price - a.price) <= tol) {
        pairedHighs.add(a.index);
        pairedHighs.add(b.index);
        const level = Math.max(a.price, b.price);
        let sweptAt: number | undefined;
        for (let k = b.confirmedIndex; k < candles.length; k++) {
          if (candles[k].high > level) {
            sweptAt = candles[k].time;
            break;
          }
        }
        concepts.push({
          id: `${symbol}:${timeframe}:eqh:${a.time}:${b.time}`,
          symbol,
          type: "eqh",
          category: "liquidity",
          timeframe,
          direction: "bearish",
          status: sweptAt !== undefined ? "swept" : "active",
          startTime: a.time,
          endTime: sweptAt ?? null,
          confirmedAt: b.confirmedAt,
          mitigatedAt: sweptAt,
          high: level,
          low: Math.min(a.price, b.price),
          label: `${tfShort(timeframe)} EQH`,
          reason: `Equal Highs cluster (buy-side stops resting above clean highs).`,
          lectureRef: "Month 2 / Month 4 · Lecture 11 (Clean Highs & Liquidity Pools)",
          priority: timeframe === "1m" ? 6 : 8,
        });
        break;
      }
    }
  }

  const pairedLows = new Set<number>();
  for (let i = 0; i < lows.length; i++) {
    const a = lows[i];
    if (pairedLows.has(a.index)) continue;
    for (let j = i + 1; j < lows.length; j++) {
      const b = lows[j];
      const barDiff = b.index - a.index;
      if (barDiff < config.equalLevelMinBars) continue;
      if (barDiff > config.equalLevelMaxBars) break;
      if (a.sweptIndex !== undefined && a.sweptIndex < b.index - 1) break;

      const atr = atrSeries[b.index] || tickSize * 8;
      const tol = Math.max(config.equalLevelAtrTolerance * atr, tickSize * 2);
      if (Math.abs(b.price - a.price) <= tol) {
        pairedLows.add(a.index);
        pairedLows.add(b.index);
        const level = Math.min(a.price, b.price);
        let sweptAt: number | undefined;
        for (let k = b.confirmedIndex; k < candles.length; k++) {
          if (candles[k].low < level) {
            sweptAt = candles[k].time;
            break;
          }
        }
        concepts.push({
          id: `${symbol}:${timeframe}:eql:${a.time}:${b.time}`,
          symbol,
          type: "eql",
          category: "liquidity",
          timeframe,
          direction: "bullish",
          status: sweptAt !== undefined ? "swept" : "active",
          startTime: a.time,
          endTime: sweptAt ?? null,
          confirmedAt: b.confirmedAt,
          mitigatedAt: sweptAt,
          high: Math.max(a.price, b.price),
          low: level,
          label: `${tfShort(timeframe)} EQL`,
          reason: `Equal Lows cluster (sell-side stops resting below clean lows).`,
          lectureRef: "Month 2 / Month 4 · Lecture 11 (Clean Lows & Liquidity Pools)",
          priority: timeframe === "1m" ? 6 : 8,
        });
        break;
      }
    }
  }

  // 2. Unswept (or recently swept) prominent BSL / SSL pools (keep most recent 4 per side on TF)
  const activeHighs = highs.filter((h) => h.sweptAt === undefined && !pairedHighs.has(h.index)).slice(-4);
  for (const h of activeHighs) {
    concepts.push({
      id: `${symbol}:${timeframe}:bsl:${h.time}`,
      symbol,
      type: "bsl",
      category: "liquidity",
      timeframe,
      direction: "bearish",
      status: "active",
      startTime: h.time,
      endTime: null,
      confirmedAt: h.confirmedAt,
      high: h.price,
      low: h.price,
      label: `${tfShort(timeframe)} BSL`,
      reason: `Resting buy-side liquidity above unbroken ${tfShort(timeframe)} swing high.`,
      lectureRef: "Month 4 · Lecture 11 (Liquidity Pools)",
      priority: timeframe === "1m" ? 3 : 5,
    });
  }

  const activeLows = lows.filter((l) => l.sweptAt === undefined && !pairedLows.has(l.index)).slice(-4);
  for (const l of activeLows) {
    concepts.push({
      id: `${symbol}:${timeframe}:ssl:${l.time}`,
      symbol,
      type: "ssl",
      category: "liquidity",
      timeframe,
      direction: "bullish",
      status: "active",
      startTime: l.time,
      endTime: null,
      confirmedAt: l.confirmedAt,
      high: l.price,
      low: l.price,
      label: `${tfShort(timeframe)} SSL`,
      reason: `Resting sell-side liquidity below unbroken ${tfShort(timeframe)} swing low.`,
      lectureRef: "Month 4 · Lecture 11 (Liquidity Pools)",
      priority: timeframe === "1m" ? 3 : 5,
    });
  }

  return concepts;
}

interface DaySummary {
  dayKey: string;
  firstTime: number;
  lastTime: number;
  high: number;
  highTime: number;
  low: number;
  lowTime: number;
  midnightOpen?: { price: number; time: number };
  /** 16:00 ET RTH cash close (last bar closing at/before 16:00 ET). */
  rthClose?: { price: number; time: number };
  /** 09:30 ET RTH open bar. */
  rthOpen?: { price: number; time: number };
  /** NY RTH High / Low (09:30-16:00 ET for index futures; 07:00-10:00 ET for FX). */
  nyHigh?: { price: number; time: number };
  nyLow?: { price: number; time: number };
  nyEnd?: number;
  /** Asia (20:00-00:00 ET of previous evening) & London (02:00-05:00 ET). */
  londonHigh?: { price: number; time: number };
  londonLow?: { price: number; time: number };
  londonEnd?: number;
  asiaHigh?: { price: number; time: number };
  asiaLow?: { price: number; time: number };
  asiaEnd?: number;
}

/**
 * Detect PDH/PDL, PWH/PWL, PDC (16:00 ET), RTH ORG Gap (16:00 -> 09:30 ET + 50% CE),
 * NY H/L (09:30-16:00 ET), Asia H/L, London H/L, and Midnight Open from 1m candles.
 * Strictly zero-lookahead: a level only confirms once its defining window closes.
 */
export function detectSessionAndReferenceLevels(
  symbol: string,
  candles1m: readonly CandleData[],
  replayTime: number,
  tickSize: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ConceptObject[] {
  if (candles1m.length === 0) return [];
  const concepts: ConceptObject[] = [];
  const isIndex = isIndexFuturesSymbol(symbol, config);
  const nyStartMin = isIndex ? 9 * 60 + 30 : 7 * 60;
  const nyEndMin = isIndex ? 16 * 60 : 10 * 60;
  const barSec = tfDurationSec("1m");

  const days = new Map<string, DaySummary>();
  const dayOrder: string[] = [];

  const weeks = new Map<
    string,
    {
      weekKey: string;
      high: number;
      highTime: number;
      low: number;
      lowTime: number;
      close: number;
      closeTime: number;
      lastTime: number;
    }
  >();
  const weekOrder: string[] = [];

  for (let i = 0; i < candles1m.length; i++) {
    const c = candles1m[i];
    if (c.time > replayTime) break;
    const wc = toNyWallClock(c.time);

    let d = days.get(wc.dayKey);
    if (!d) {
      d = {
        dayKey: wc.dayKey,
        firstTime: c.time,
        lastTime: c.time,
        high: c.high,
        highTime: c.time,
        low: c.low,
        lowTime: c.time,
      };
      days.set(wc.dayKey, d);
      dayOrder.push(wc.dayKey);
    }
    d.lastTime = c.time;
    if (c.high > d.high) { d.high = c.high; d.highTime = c.time; }
    if (c.low < d.low) { d.low = c.low; d.lowTime = c.time; }

    // Midnight NY Open (00:00 ET)
    if (wc.minutesOfDay === 0 && !d.midnightOpen) {
      d.midnightOpen = { price: c.open, time: c.time };
    }
    // 09:30 ET RTH Open
    if (wc.minutesOfDay === 9 * 60 + 30 && !d.rthOpen) {
      d.rthOpen = { price: c.open, time: c.time };
    }
    // 16:00 ET RTH Close (the 15:59 bar closing at 16:00 ET, or 16:00 bar open/close)
    if (wc.minutesOfDay >= 15 * 60 + 55 && wc.minutesOfDay <= 16 * 60) {
      d.rthClose = { price: c.close, time: c.time };
    }

    // NY Session High / Low
    if (wc.minutesOfDay >= nyStartMin && wc.minutesOfDay < nyEndMin) {
      if (!d.nyHigh || c.high > d.nyHigh.price) d.nyHigh = { price: c.high, time: c.time };
      if (!d.nyLow || c.low < d.nyLow.price) d.nyLow = { price: c.low, time: c.time };
      d.nyEnd = c.time + barSec;
    }

    // London (02:00-05:00 ET)
    if (wc.minutesOfDay >= 2 * 60 && wc.minutesOfDay < 5 * 60) {
      if (!d.londonHigh || c.high > d.londonHigh.price) d.londonHigh = { price: c.high, time: c.time };
      if (!d.londonLow || c.low < d.londonLow.price) d.londonLow = { price: c.low, time: c.time };
      d.londonEnd = c.time + barSec;
    }

    // Asia (20:00-23:59 ET)
    if (wc.minutesOfDay >= 20 * 60) {
      if (!d.asiaHigh || c.high > d.asiaHigh.price) d.asiaHigh = { price: c.high, time: c.time };
      if (!d.asiaLow || c.low < d.asiaLow.price) d.asiaLow = { price: c.low, time: c.time };
      d.asiaEnd = c.time + barSec;
    }

    // Weekly tracker
    let w = weeks.get(wc.weekKey);
    if (!w) {
      w = {
        weekKey: wc.weekKey,
        high: c.high,
        highTime: c.time,
        low: c.low,
        lowTime: c.time,
        close: c.close,
        closeTime: c.time,
        lastTime: c.time,
      };
      weeks.set(wc.weekKey, w);
      weekOrder.push(wc.weekKey);
    }
    w.lastTime = c.time;
    w.close = c.close;
    w.closeTime = c.time;
    if (c.high > w.high) { w.high = c.high; w.highTime = c.time; }
    if (c.low < w.low) { w.low = c.low; w.lowTime = c.time; }
  }

  const currentDayKey = dayOrder[dayOrder.length - 1];
  const currentWc = toNyWallClock(replayTime);

  const findSweepTime = (price: number, dir: "above" | "below", afterSec: number): number | undefined => {
    for (let i = 0; i < candles1m.length; i++) {
      const c = candles1m[i];
      if (c.time > replayTime) break;
      if (c.time <= afterSec) continue;
      if (dir === "above" && c.high > price) return c.time;
      if (dir === "below" && c.low < price) return c.time;
    }
    return undefined;
  };

  // Emit PDH / PDL / PDC / NY H/L from the most recent completed prior day
  if (dayOrder.length >= 2) {
    const prevKey = dayOrder[dayOrder.length - 2];
    const prev = days.get(prevKey)!;
    const cur = days.get(currentDayKey)!;
    const dayStartConfirm = cur.firstTime;

    const pdhSwept = findSweepTime(prev.high, "above", dayStartConfirm);
    concepts.push({
      id: `${symbol}:1D:pdh:${prev.dayKey}`,
      symbol,
      type: "pdh",
      category: "liquidity",
      timeframe: "1D",
      direction: "bearish",
      status: pdhSwept ? "swept" : "active",
      startTime: prev.highTime,
      endTime: pdhSwept ?? null,
      confirmedAt: dayStartConfirm,
      mitigatedAt: pdhSwept,
      high: prev.high,
      low: prev.high,
      label: "PDH",
      reason: `Previous Day High (${prev.dayKey}) resting buy-side liquidity.`,
      lectureRef: "Month 4 · Lecture 11 / Month 9 (Previous Day High/Low)",
      priority: 9,
    });

    const pdlSwept = findSweepTime(prev.low, "below", dayStartConfirm);
    concepts.push({
      id: `${symbol}:1D:pdl:${prev.dayKey}`,
      symbol,
      type: "pdl",
      category: "liquidity",
      timeframe: "1D",
      direction: "bullish",
      status: pdlSwept ? "swept" : "active",
      startTime: prev.lowTime,
      endTime: pdlSwept ?? null,
      confirmedAt: dayStartConfirm,
      mitigatedAt: pdlSwept,
      high: prev.low,
      low: prev.low,
      label: "PDL",
      reason: `Previous Day Low (${prev.dayKey}) resting sell-side liquidity.`,
      lectureRef: "Month 4 · Lecture 11 / Month 9 (Previous Day High/Low)",
      priority: 9,
    });

    // Previous Day Close (16:00 ET RTH Close)
    if (prev.rthClose) {
      concepts.push({
        id: `${symbol}:1D:pdc:${prev.dayKey}`,
        symbol,
        type: "pdc",
        category: "liquidity",
        timeframe: "1D",
        direction: "neutral",
        status: "active",
        startTime: prev.rthClose.time,
        endTime: null,
        confirmedAt: prev.rthClose.time + barSec,
        high: prev.rthClose.price,
        low: prev.rthClose.price,
        label: "PDC",
        reason: `Previous Day 16:00 ET RTH Closing Price (${prev.dayKey}).`,
        lectureRef: "Confirmed NY Model Rule (16:00 ET RTH Close)",
        priority: 7,
      });
    }

    // Prior NY Session High / Low (09:30-16:00 ET)
    if (prev.nyHigh && prev.nyLow && prev.nyEnd) {
      const nyhSwept = findSweepTime(prev.nyHigh.price, "above", prev.nyEnd);
      const nylSwept = findSweepTime(prev.nyLow.price, "below", prev.nyEnd);
      concepts.push({
        id: `${symbol}:1h:ny_high:${prev.dayKey}`,
        symbol,
        type: "ny_high",
        category: "liquidity",
        timeframe: "1h",
        direction: "bearish",
        status: nyhSwept ? "swept" : "active",
        startTime: prev.nyHigh.time,
        endTime: nyhSwept ?? null,
        confirmedAt: prev.nyEnd,
        mitigatedAt: nyhSwept,
        high: prev.nyHigh.price,
        low: prev.nyHigh.price,
        label: "NY High",
        reason: `Prior New York RTH High (09:30–16:00 ET).`,
        lectureRef: "Month 10 · Lecture 10 (NY RTH Session High/Low)",
        priority: 8,
      });
      concepts.push({
        id: `${symbol}:1h:ny_low:${prev.dayKey}`,
        symbol,
        type: "ny_low",
        category: "liquidity",
        timeframe: "1h",
        direction: "bullish",
        status: nylSwept ? "swept" : "active",
        startTime: prev.nyLow.time,
        endTime: nylSwept ?? null,
        confirmedAt: prev.nyEnd,
        mitigatedAt: nylSwept,
        high: prev.nyLow.price,
        low: prev.nyLow.price,
        label: "NY Low",
        reason: `Prior New York RTH Low (09:30–16:00 ET).`,
        lectureRef: "Month 10 · Lecture 10 (NY RTH Session High/Low)",
        priority: 8,
      });
    }
  }

  // Emit RTH ORG Gaps (prior 16:00 ET close -> today 09:30 ET open, with 50% CE), carried forward
  for (let idx = 1; idx < dayOrder.length; idx++) {
    const prev = days.get(dayOrder[idx - 1])!;
    const cur = days.get(dayOrder[idx])!;
    if (!prev.rthClose || !cur.rthOpen) continue;
    const high = Math.max(prev.rthClose.price, cur.rthOpen.price);
    const low = Math.min(prev.rthClose.price, cur.rthOpen.price);
    if (high - low < tickSize * 2) continue;
    const ce = (high + low) / 2;
    const { label, ageTradingDays } = formatCarryAgeLabel("RTH ORG", cur.rthOpen.time, replayTime);
    if (ageTradingDays > config.orgMaxCarryDays) continue;

    concepts.push({
      id: `${symbol}:1m:rth_org_gap:${cur.dayKey}`,
      symbol,
      type: "rth_org_gap",
      category: "liquidity",
      timeframe: "1m",
      direction: cur.rthOpen.price > prev.rthClose.price ? "bullish" : "bearish",
      status: "active",
      startTime: cur.rthOpen.time,
      endTime: null,
      confirmedAt: cur.rthOpen.time,
      high,
      low,
      midpoint: ce,
      ageTradingDays,
      label,
      reason: `RTH Opening Range Gap from prior 16:00 ET close to 09:30 ET open (50% CE drawn).`,
      lectureRef: "Core SMC Lecture / Confirmed NY Model Rule (RTH ORG Gap)",
      priority: 9,
    });
  }

  // Emit current day's Midnight Open, completed London H/L, and completed prior Asia H/L
  const curDay = days.get(currentDayKey);
  if (curDay) {
    if (curDay.midnightOpen) {
      concepts.push({
        id: `${symbol}:1m:midnight_open:${curDay.dayKey}`,
        symbol,
        type: "midnight_open",
        category: "liquidity",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: curDay.midnightOpen.time,
        endTime: null,
        confirmedAt: curDay.midnightOpen.time,
        high: curDay.midnightOpen.price,
        low: curDay.midnightOpen.price,
        label: "Midnight Open",
        reason: `00:00 ET New York Midnight Open (Power Three manipulation filter).`,
        lectureRef: "Month 8 / Month 9 · Lecture 1 (Midnight NY Open)",
        priority: 7,
      });
    }

    // London H/L confirmed once current time >= 05:00 ET
    if (curDay.londonHigh && curDay.londonLow && currentWc.minutesOfDay >= 5 * 60) {
      const lhSwept = findSweepTime(curDay.londonHigh.price, "above", curDay.londonEnd ?? curDay.londonHigh.time);
      const llSwept = findSweepTime(curDay.londonLow.price, "below", curDay.londonEnd ?? curDay.londonLow.time);
      concepts.push({
        id: `${symbol}:15m:session_high:london:${curDay.dayKey}`,
        symbol,
        type: "session_high",
        category: "liquidity",
        timeframe: "15m",
        direction: "bearish",
        status: lhSwept ? "swept" : "active",
        startTime: curDay.londonHigh.time,
        endTime: lhSwept ?? null,
        confirmedAt: curDay.londonEnd ?? curDay.londonHigh.time,
        mitigatedAt: lhSwept,
        high: curDay.londonHigh.price,
        low: curDay.londonHigh.price,
        label: "London H",
        reason: `London session high (02:00–05:00 ET) buy-side liquidity.`,
        lectureRef: "Month 8 · Lecture 2 (London Killzone)",
        priority: 7,
      });
      concepts.push({
        id: `${symbol}:15m:session_low:london:${curDay.dayKey}`,
        symbol,
        type: "session_low",
        category: "liquidity",
        timeframe: "15m",
        direction: "bullish",
        status: llSwept ? "swept" : "active",
        startTime: curDay.londonLow.time,
        endTime: llSwept ?? null,
        confirmedAt: curDay.londonEnd ?? curDay.londonLow.time,
        mitigatedAt: llSwept,
        high: curDay.londonLow.price,
        low: curDay.londonLow.price,
        label: "London L",
        reason: `London session low (02:00–05:00 ET) sell-side liquidity.`,
        lectureRef: "Month 8 · Lecture 2 (London Killzone)",
        priority: 7,
      });
    }
  }

  // Prior evening's Asia H/L (20:00-00:00 ET) confirmed at 00:00 ET
  if (dayOrder.length >= 2) {
    const prev = days.get(dayOrder[dayOrder.length - 2])!;
    const cur = days.get(currentDayKey)!;
    if (prev.asiaHigh && prev.asiaLow) {
      const ahSwept = findSweepTime(prev.asiaHigh.price, "above", cur.firstTime);
      const alSwept = findSweepTime(prev.asiaLow.price, "below", cur.firstTime);
      concepts.push({
        id: `${symbol}:15m:session_high:asia:${prev.dayKey}`,
        symbol,
        type: "session_high",
        category: "liquidity",
        timeframe: "15m",
        direction: "bearish",
        status: ahSwept ? "swept" : "active",
        startTime: prev.asiaHigh.time,
        endTime: ahSwept ?? null,
        confirmedAt: cur.firstTime,
        mitigatedAt: ahSwept,
        high: prev.asiaHigh.price,
        low: prev.asiaHigh.price,
        label: "Asia H",
        reason: `Asian session high (20:00–00:00 ET) buy-side liquidity.`,
        lectureRef: "Month 8 / Month 9 · Lecture 1 (Asian Range)",
        priority: 7,
      });
      concepts.push({
        id: `${symbol}:15m:session_low:asia:${prev.dayKey}`,
        symbol,
        type: "session_low",
        category: "liquidity",
        timeframe: "15m",
        direction: "bullish",
        status: alSwept ? "swept" : "active",
        startTime: prev.asiaLow.time,
        endTime: alSwept ?? null,
        confirmedAt: cur.firstTime,
        mitigatedAt: alSwept,
        high: prev.asiaLow.price,
        low: prev.asiaLow.price,
        label: "Asia L",
        reason: `Asian session low (20:00–00:00 ET) sell-side liquidity.`,
        lectureRef: "Month 8 / Month 9 · Lecture 1 (Asian Range)",
        priority: 7,
      });
    }
  }

  // Previous Week High / Low (PWH / PWL)
  if (weekOrder.length >= 2) {
    const prevW = weeks.get(weekOrder[weekOrder.length - 2])!;
    const curW = weeks.get(weekOrder[weekOrder.length - 1])!;
    const pwhSwept = findSweepTime(prevW.high, "above", prevW.lastTime);
    const pwlSwept = findSweepTime(prevW.low, "below", prevW.lastTime);
    const confirmT = Math.min(curW.lastTime, prevW.lastTime + barSec);
    concepts.push({
      id: `${symbol}:1W:pwh:${prevW.weekKey}`,
      symbol,
      type: "pwh",
      category: "liquidity",
      timeframe: "1W",
      direction: "bearish",
      status: pwhSwept ? "swept" : "active",
      startTime: prevW.highTime,
      endTime: pwhSwept ?? null,
      confirmedAt: confirmT,
      mitigatedAt: pwhSwept,
      high: prevW.high,
      low: prevW.high,
      label: "PWH",
      reason: `Previous Week High external buy-side liquidity.`,
      lectureRef: "Month 5 / Month 7 (Weekly Range Liquidity)",
      priority: 9,
    });
    concepts.push({
      id: `${symbol}:1W:pwl:${prevW.weekKey}`,
      symbol,
      type: "pwl",
      category: "liquidity",
      timeframe: "1W",
      direction: "bullish",
      status: pwlSwept ? "swept" : "active",
      startTime: prevW.lowTime,
      endTime: pwlSwept ?? null,
      confirmedAt: confirmT,
      mitigatedAt: pwlSwept,
      high: prevW.low,
      low: prevW.low,
      label: "PWL",
      reason: `Previous Week Low external sell-side liquidity.`,
      lectureRef: "Month 5 / Month 7 (Weekly Range Liquidity)",
      priority: 9,
    });
    concepts.push({
      id: `${symbol}:1W:pwc:${prevW.weekKey}`,
      symbol,
      type: "pwc",
      category: "liquidity",
      timeframe: "1W",
      direction: "neutral",
      status: "active",
      startTime: prevW.closeTime,
      endTime: null,
      confirmedAt: confirmT,
      high: prevW.close,
      low: prevW.close,
      label: "PWC",
      reason: `Previous Week Closing Price (${prevW.weekKey}).`,
      lectureRef: "Month 5 / Month 7 (Weekly Range Reference)",
      priority: 8,
    });
  }

  return concepts;
}

const LOOKBACK_WINDOWS = [20, 40, 60] as const;

/**
 * Detect 20 / 40 / 60 trading-day lookback range highs and lows from completed 1D candles.
 * Strictly zero-lookahead: uses only daily bars strictly prior to the current replay day.
 */
export function detectLookbackRanges(
  symbol: string,
  candles1D: readonly CandleData[],
  replayTime: number,
): ConceptObject[] {
  if (candles1D.length < 2) return [];
  const barSec = tfDurationSec("1D");
  const curDayKey = toNyWallClock(replayTime).dayKey;

  // Completed prior daily bars only (never inspect the still-forming current day)
  const completed: CandleData[] = [];
  for (let i = 0; i < candles1D.length; i++) {
    const c = candles1D[i];
    if (c.time > replayTime) break;
    if (toNyWallClock(c.time).dayKey === curDayKey) break;
    completed.push(c);
  }
  if (completed.length < 20) return [];

  const lastCompleted = completed[completed.length - 1];
  const confirmT = Math.min(replayTime, lastCompleted.time + barSec);
  const concepts: ConceptObject[] = [];

  for (const win of LOOKBACK_WINDOWS) {
    if (completed.length < win) continue;
    const slice = completed.slice(-win);
    let hiBar = slice[0];
    let loBar = slice[0];
    for (let i = 1; i < slice.length; i++) {
      if (slice[i].high > hiBar.high) hiBar = slice[i];
      if (slice[i].low < loBar.low) loBar = slice[i];
    }

    concepts.push({
      id: `${symbol}:1D:lookback_high:${win}d:${hiBar.time}`,
      symbol,
      type: "lookback_high",
      category: "liquidity",
      timeframe: "1D",
      direction: "bearish",
      status: "active",
      startTime: hiBar.time,
      endTime: null,
      confirmedAt: confirmT,
      high: hiBar.high,
      low: hiBar.high,
      label: `${win}D High`,
      reason: `${win}-trading-day IPDA lookback range high.`,
      lectureRef: "Month 5 · IPDA Data Ranges (20 / 40 / 60 Day Lookback)",
      priority: win === 20 ? 9 : 8,
    });

    concepts.push({
      id: `${symbol}:1D:lookback_low:${win}d:${loBar.time}`,
      symbol,
      type: "lookback_low",
      category: "liquidity",
      timeframe: "1D",
      direction: "bullish",
      status: "active",
      startTime: loBar.time,
      endTime: null,
      confirmedAt: confirmT,
      high: loBar.low,
      low: loBar.low,
      label: `${win}D Low`,
      reason: `${win}-trading-day IPDA lookback range low.`,
      lectureRef: "Month 5 · IPDA Data Ranges (20 / 40 / 60 Day Lookback)",
      priority: win === 20 ? 9 : 8,
    });
  }

  return concepts;
}

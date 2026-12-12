/* ------------------------------------------------------------------ */
/*  Tier 2 Detector: Index Futures NY Session Clocks                   */
/*  09:30 Open, 09:30-09:33 Settle Window, 09:30-10:30 Opening Range,  */
/*  AM (09:30-12:00), Lunch (12:00-13:30), PM (13:30-16:00) ET.        */
/*  Strictly zero-lookahead: bands & OR bounds only use bars <= replay.*/
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  isIndexFuturesSymbol,
  type ConceptEngineConfig,
} from "../config";
import { toNyWallClock } from "../timezone";
import type { ConceptObject } from "../types";

interface DaySessionAccum {
  dayKey: string;
  weekday: string;
  open930Time: number | null;
  open930Price: number | null;
  settleStart: number | null;
  settleEnd: number | null;
  settleHigh: number;
  settleLow: number;
  orStart: number | null;
  orEnd: number | null;
  orHigh: number;
  orLow: number;
  amStart: number | null;
  amEnd: number | null;
  lunchStart: number | null;
  lunchEnd: number | null;
  pmStart: number | null;
  pmEnd: number | null;
  dayHigh: number;
  dayLow: number;
}

export function detectIndexSessionClocks(
  symbol: string,
  candles1m: readonly CandleData[],
  replayTime: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ConceptObject[] {
  if (candles1m.length === 0 || !isIndexFuturesSymbol(symbol, config)) return [];

  const days = new Map<string, DaySessionAccum>();
  const dayOrder: string[] = [];

  for (const c of candles1m) {
    if (c.time > replayTime) break;
    const wc = toNyWallClock(c.time);
    let acc = days.get(wc.dayKey);
    if (!acc) {
      acc = {
        dayKey: wc.dayKey,
        weekday: wc.weekday,
        open930Time: null,
        open930Price: null,
        settleStart: null,
        settleEnd: null,
        settleHigh: -Infinity,
        settleLow: Infinity,
        orStart: null,
        orEnd: null,
        orHigh: -Infinity,
        orLow: Infinity,
        amStart: null,
        amEnd: null,
        lunchStart: null,
        lunchEnd: null,
        pmStart: null,
        pmEnd: null,
        dayHigh: -Infinity,
        dayLow: Infinity,
      };
      days.set(wc.dayKey, acc);
      dayOrder.push(wc.dayKey);
    }

    if (c.high > acc.dayHigh) acc.dayHigh = c.high;
    if (c.low < acc.dayLow) acc.dayLow = c.low;

    const m = wc.minutesOfDay;
    // 09:30 ET Open (exact first candle at or right after 09:30 within RTH)
    if (m >= 570 && m < 960 && acc.open930Time === null) {
      acc.open930Time = c.time;
      acc.open930Price = c.open;
    }

    // 09:30 - 09:33 ET Settle Window (first eligible candle is 09:34 ET)
    if (m >= 570 && m <= 573) {
      if (acc.settleStart === null) acc.settleStart = c.time;
      acc.settleEnd = c.time + 60;
      if (c.high > acc.settleHigh) acc.settleHigh = c.high;
      if (c.low < acc.settleLow) acc.settleLow = c.low;
    }

    // 09:30 - 10:30 ET Opening Range
    if (m >= 570 && m < 630) {
      if (acc.orStart === null) acc.orStart = c.time;
      acc.orEnd = c.time + 60;
      if (c.high > acc.orHigh) acc.orHigh = c.high;
      if (c.low < acc.orLow) acc.orLow = c.low;
    }

    // AM Session: 09:30 - 12:00 ET
    if (m >= 570 && m < 720) {
      if (acc.amStart === null) acc.amStart = c.time;
      acc.amEnd = c.time + 60;
    }

    // NY Lunch: 12:00 - 13:30 ET
    if (m >= 720 && m < 810) {
      if (acc.lunchStart === null) acc.lunchStart = c.time;
      acc.lunchEnd = c.time + 60;
    }

    // PM Session: 13:30 - 16:00 ET
    if (m >= 810 && m < 960) {
      if (acc.pmStart === null) acc.pmStart = c.time;
      acc.pmEnd = c.time + 60;
    }
  }

  // Keep only the latest 2 trading days to avoid visual clutter
  const recentKeys = dayOrder.slice(-2);
  const concepts: ConceptObject[] = [];

  for (const key of recentKeys) {
    const d = days.get(key)!;
    const isLatest = key === recentKeys[recentKeys.length - 1];
    const refHigh = Number.isFinite(d.dayHigh) ? d.dayHigh : 0;
    const refLow = Number.isFinite(d.dayLow) ? d.dayLow : 0;

    if (d.open930Time !== null && d.open930Price !== null) {
      concepts.push({
        id: `${symbol}:1m:ny_open_930:${d.dayKey}`,
        symbol,
        type: "ny_open_930",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.open930Time,
        endTime: d.open930Time,
        confirmedAt: d.open930Time,
        high: d.open930Price,
        low: d.open930Price,
        label: "09:30 Open",
        reason: `NY equities RTH open at 09:30 ET (${d.open930Price.toFixed(2)})`,
        lectureRef: "Core Content Month 10 — Index Futures NY Open",
        priority: isLatest ? 7 : 4,
      });
    }

    if (d.settleStart !== null && d.settleEnd !== null) {
      concepts.push({
        id: `${symbol}:1m:settle_window:${d.dayKey}`,
        symbol,
        type: "settle_window",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.settleStart,
        endTime: Math.min(d.settleEnd, replayTime + 60),
        confirmedAt: d.settleStart,
        high: Number.isFinite(d.settleHigh) ? d.settleHigh : refHigh,
        low: Number.isFinite(d.settleLow) ? d.settleLow : refLow,
        label: "9:30–9:33 Settle",
        reason: "NY 9:30–9:33 ET opening settle window — wait for 09:34 ET before NY Open model entries",
        lectureRef: "NY 9:30 Open Model — Settle Window Rule",
        priority: isLatest ? 6 : 3,
      });
    }

    if (d.orStart !== null && d.orEnd !== null && Number.isFinite(d.orHigh) && Number.isFinite(d.orLow)) {
      concepts.push({
        id: `${symbol}:1m:opening_range:${d.dayKey}`,
        symbol,
        type: "opening_range",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.orStart,
        endTime: Math.min(d.orEnd, replayTime + 60),
        confirmedAt: d.orStart,
        high: d.orHigh,
        low: d.orLow,
        midpoint: (d.orHigh + d.orLow) / 2,
        label: "NY OR (9:30–10:30)",
        reason: `NY Opening Range (09:30–10:30 ET): ${d.orLow.toFixed(2)} – ${d.orHigh.toFixed(2)}`,
        lectureRef: "Core Content Month 10 — Opening Range",
        priority: isLatest ? 6 : 3,
      });
    }

    if (d.amStart !== null && d.amEnd !== null) {
      concepts.push({
        id: `${symbol}:1m:session_am:${d.dayKey}`,
        symbol,
        type: "session_am",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.amStart,
        endTime: Math.min(d.amEnd, replayTime + 60),
        confirmedAt: d.amStart,
        high: refHigh,
        low: refLow,
        label: "NY AM",
        reason: "NY AM Session (09:30–12:00 ET)",
        lectureRef: "Core Content Month 10 — Index Futures Sessions",
        priority: 3,
      });
    }

    if (d.lunchStart !== null && d.lunchEnd !== null) {
      concepts.push({
        id: `${symbol}:1m:session_lunch:${d.dayKey}`,
        symbol,
        type: "session_lunch",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.lunchStart,
        endTime: Math.min(d.lunchEnd, replayTime + 60),
        confirmedAt: d.lunchStart,
        high: refHigh,
        low: refLow,
        label: "NY Lunch",
        reason: "NY Lunch consolidation / stop-hunt window (12:00–13:30 ET)",
        lectureRef: "Core Content Month 10 — NY Lunch Macro",
        priority: 4,
      });
    }

    if (d.pmStart !== null && d.pmEnd !== null) {
      concepts.push({
        id: `${symbol}:1m:session_pm:${d.dayKey}`,
        symbol,
        type: "session_pm",
        category: "sessions",
        timeframe: "1m",
        direction: "neutral",
        status: "active",
        startTime: d.pmStart,
        endTime: Math.min(d.pmEnd, replayTime + 60),
        confirmedAt: d.pmStart,
        high: refHigh,
        low: refLow,
        label: "NY PM",
        reason: "NY PM Session (13:30–16:00 ET)",
        lectureRef: "Core Content Month 10 — Index Futures Sessions",
        priority: 3,
      });
    }
  }

  return concepts;
}

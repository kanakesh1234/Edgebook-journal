/* ------------------------------------------------------------------ */
/*  Multi-chart layout definitions & TradingView-style interval parser  */
/* ------------------------------------------------------------------ */

import { TIMEFRAMES, type ChartType, type Timeframe } from "./types";

export type ChartLayoutId = "1" | "2v" | "2h" | "3l" | "3t" | "3v" | "4";

export interface ChartLayoutDef {
  id: ChartLayoutId;
  count: number;
  label: string;
}

export const CHART_LAYOUTS: readonly ChartLayoutDef[] = [
  { id: "1", count: 1, label: "Single chart" },
  { id: "2v", count: 2, label: "Side by side" },
  { id: "2h", count: 2, label: "Stacked" },
  { id: "3l", count: 3, label: "1 left, 2 right" },
  { id: "3t", count: 3, label: "1 top, 2 bottom" },
  { id: "3v", count: 3, label: "3 columns" },
  { id: "4", count: 4, label: "2 × 2 grid" },
];

export interface ChartScaleState {
  mode: "normal" | "log" | "percent";
  auto: boolean;
  invert: boolean;
}

export const DEFAULT_PANE_SCALE: ChartScaleState = {
  mode: "normal",
  auto: true,
  invert: false,
};

export interface ChartPaneConfig {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  scale: ChartScaleState;
}

const DEFAULT_PANE_TIMEFRAMES: readonly Timeframe[] = ["15m", "1m", "1h", "1D"];

export function createDefaultPanes(
  count: number,
  existing: ChartPaneConfig[],
  primarySymbol: string,
  primaryTf: Timeframe,
  primaryChartType: ChartType = "candlestick",
  primaryScale: ChartScaleState = DEFAULT_PANE_SCALE,
  availableSymbols: string[] = [primarySymbol],
): ChartPaneConfig[] {
  const out: ChartPaneConfig[] = [];
  const syms = availableSymbols.length > 0 ? availableSymbols : [primarySymbol];
  for (let i = 0; i < count; i++) {
    if (existing[i]) {
      out.push({
        ...existing[i],
        scale: { ...DEFAULT_PANE_SCALE, ...existing[i].scale },
      });
      continue;
    }
    const sym = i === 0 ? primarySymbol : (syms[i] ?? primarySymbol);
    const fallbackTf = DEFAULT_PANE_TIMEFRAMES[i] ?? primaryTf;
    const tf = i === 0 ? primaryTf : (fallbackTf === primaryTf ? (primaryTf === "1m" ? "15m" : "1m") : fallbackTf);
    out.push({
      id: `pane-${i + 1}`,
      symbol: sym,
      timeframe: tf,
      chartType: existing[0]?.chartType ?? primaryChartType,
      scale: { ...(existing[0]?.scale ?? primaryScale) },
    });
  }
  return out;
}

const VALID_TF_SET = new Set<string>(TIMEFRAMES);

/**
 * Parse TradingView-style keyboard interval shortcuts into a supported Timeframe.
 * Examples:
 * - "1" -> "1m", "15" / "15m" / "15min" -> "15m"
 * - "60" / "1h" / "1hr" -> "1h", "240" / "4h" -> "4h"
 * - "d" / "1d" / "daily" -> "1D"
 * - "5s" / "15sec" -> "5s" / "15s"
 */
export function parseIntervalInput(raw: string): Timeframe | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;

  if (s === "d" || s === "1d" || s === "day" || s === "daily" || s === "1day") {
    return "1D";
  }

  // Exact numeric minutes (TradingView convention: "1" -> 1m, "60" -> 1h, "240" -> 4h)
  if (/^\d+$/.test(s)) {
    const mins = Number(s);
    if (mins === 60) return "1h";
    if (mins === 120) return "2h";
    if (mins === 240) return "4h";
    const m = `${mins}m`;
    return VALID_TF_SET.has(m) ? (m as Timeframe) : null;
  }

  const secMatch = /^(\d+)(?:s|sec|secs|second|seconds)$/.exec(s);
  if (secMatch) {
    const tf = `${Number(secMatch[1])}s`;
    return VALID_TF_SET.has(tf) ? (tf as Timeframe) : null;
  }

  const minMatch = /^(\d+)(?:m|min|mins|minute|minutes)$/.exec(s);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (mins === 60) return "1h";
    if (mins === 120) return "2h";
    if (mins === 240) return "4h";
    const tf = `${mins}m`;
    return VALID_TF_SET.has(tf) ? (tf as Timeframe) : null;
  }

  const hrMatch = /^(\d+)(?:h|hr|hrs|hour|hours)$/.exec(s);
  if (hrMatch) {
    const tf = `${Number(hrMatch[1])}h`;
    return VALID_TF_SET.has(tf) ? (tf as Timeframe) : null;
  }

  const dayMatch = /^(\d+)(?:d|day|days)$/.exec(s);
  if (dayMatch) {
    const tf = `${Number(dayMatch[1])}D`;
    return VALID_TF_SET.has(tf) ? (tf as Timeframe) : null;
  }

  return null;
}

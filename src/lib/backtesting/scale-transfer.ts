import type { CandleData } from "./data/types";

export interface LogicalViewSnapshot {
  /** Visible bar count (to - from). */
  span: number;
  /** Bars of whitespace / offset to the right of the tip bar (to - tipIdx). */
  rightOffset: number;
}

export interface PriceZoomSnapshot {
  /** True when the chart was in auto-scale mode (no manual compression/expansion). */
  auto: boolean;
  /** Ratio of visible price range span to visible candles' High-Low span. */
  spanRatio: number | null;
  /** Vertical center shift relative to visible candles' High-Low span: (visCenter - dataCenter) / dataSpan. */
  centerOffsetRatio: number | null;
}

export interface PriceRange {
  from: number;
  to: number;
}

/**
 * Compute the High-Low price bounds of the candles visible within a logical range.
 * `tipIdx` is the logical index of `candles[candles.length - 1]` on the chart's timeline.
 */
export function visibleCandlePriceBounds(
  candles: readonly CandleData[],
  tipIdx: number,
  logicalFrom: number,
  logicalTo: number,
  tickSize = 0.25,
): { min: number; max: number; span: number; center: number } | null {
  const n = candles.length;
  if (n === 0) return null;

  const baseOffset = tipIdx - (n - 1);
  let startIdx = Math.max(0, Math.floor(logicalFrom - baseOffset));
  let endIdx = Math.min(n - 1, Math.ceil(logicalTo - baseOffset));

  // If the viewport is scrolled entirely into future/past whitespace, fall back to nearest visible edge.
  if (startIdx > endIdx) {
    if (logicalFrom - baseOffset >= n) {
      startIdx = Math.max(0, n - 50);
      endIdx = n - 1;
    } else {
      startIdx = 0;
      endIdx = Math.min(n - 1, 49);
    }
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = startIdx; i <= endIdx; i++) {
    const c = candles[i];
    if (c.low < min) min = c.low;
    if (c.high > max) max = c.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;

  const center = (min + max) / 2;
  const rawSpan = max - min;
  const safeTick = Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 0.25;
  const span = rawSpan > 0 ? rawSpan : Math.max(safeTick * 20, Math.abs(center) * 0.002, 1e-6);
  return { min, max, span, center };
}

/**
 * Capture the current vertical price compression/expansion percentage relative to the visible candles.
 */
export function capturePriceZoomSnapshot(
  autoScale: boolean,
  visiblePriceRange: PriceRange | null,
  candles: readonly CandleData[],
  tipIdx: number,
  logicalFrom: number,
  logicalTo: number,
  tickSize = 0.25,
): PriceZoomSnapshot {
  if (autoScale || !visiblePriceRange) {
    return { auto: true, spanRatio: null, centerOffsetRatio: null };
  }
  const visSpan = visiblePriceRange.to - visiblePriceRange.from;
  if (!Number.isFinite(visSpan) || visSpan <= 0) {
    return { auto: true, spanRatio: null, centerOffsetRatio: null };
  }
  const bounds = visibleCandlePriceBounds(candles, tipIdx, logicalFrom, logicalTo, tickSize);
  if (!bounds || bounds.span <= 0) {
    return { auto: true, spanRatio: null, centerOffsetRatio: null };
  }
  const visCenter = (visiblePriceRange.from + visiblePriceRange.to) / 2;
  const spanRatio = Math.max(0.05, Math.min(50, visSpan / bounds.span));
  const centerOffsetRatio = Math.max(-10, Math.min(10, (visCenter - bounds.center) / bounds.span));
  return { auto: false, spanRatio, centerOffsetRatio };
}

/**
 * Apply a captured price compression/expansion percentage to a different instrument's visible candles.
 */
export function applyPriceZoomSnapshot(
  snapshot: PriceZoomSnapshot | null,
  candles: readonly CandleData[],
  tipIdx: number,
  logicalFrom: number,
  logicalTo: number,
  tickSize = 0.25,
): PriceRange | null {
  if (!snapshot || snapshot.auto || !snapshot.spanRatio || !Number.isFinite(snapshot.spanRatio)) {
    return null;
  }
  const bounds = visibleCandlePriceBounds(candles, tipIdx, logicalFrom, logicalTo, tickSize);
  if (!bounds || bounds.span <= 0) return null;

  const targetSpan = bounds.span * snapshot.spanRatio;
  const offsetRatio = Number.isFinite(snapshot.centerOffsetRatio ?? 0) ? (snapshot.centerOffsetRatio ?? 0) : 0;
  const targetCenter = bounds.center + bounds.span * offsetRatio;
  const from = targetCenter - targetSpan / 2;
  const to = targetCenter + targetSpan / 2;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  return { from, to };
}

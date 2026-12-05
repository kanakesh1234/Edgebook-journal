/* ------------------------------------------------------------------ */
/*  Live forming-candle tick store (transient, zero React re-renders). */
/*                                                                      */
/*  Keeps the chart's CandleAnimator price, Buy/Sell pills, Order       */
/*  Ticket, PositionTags, and OrderEngine fills synchronized to the     */
/*  exact instant price seen on screen.                                 */
/* ------------------------------------------------------------------ */

export interface LiveTick {
  price: number;
  barTime: number;
  replayTime: number;
  updatedAt: number;
  paused: boolean;
}

const ticks = new Map<string, LiveTick>();

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function snapPriceToTick(price: number, tickSize = 0.25): number {
  if (!Number.isFinite(price)) return price;
  const tick = tickSize > 0 ? tickSize : 0.25;
  const snapped = Math.round(price / tick) * tick;
  const dot = String(tick).indexOf(".");
  const decimals = dot >= 0 ? Math.min(8, String(tick).length - dot - 1) : 0;
  return decimals > 0 ? Number(snapped.toFixed(decimals)) : Math.round(snapped);
}

/** Publish the live forming price of `symbol` for the current replay bar. */
export function publishLiveTick(
  symbol: string,
  price: number,
  barTime: number,
  replayTime: number,
  paused = false,
): void {
  if (!symbol || !Number.isFinite(price)) return;
  ticks.set(symbol, {
    price,
    barTime,
    replayTime,
    updatedAt: nowMs(),
    paused,
  });
}

/** Freeze or unfreeze the current live tick (e.g. when the user pauses mid-candle). */
export function setLiveTickPaused(symbol: string, paused: boolean): void {
  const cur = ticks.get(symbol);
  if (!cur) return;
  cur.paused = paused;
  cur.updatedAt = nowMs();
}

export function clearLiveTick(symbol: string): void {
  ticks.delete(symbol);
}

export function clearAllLiveTicks(): void {
  ticks.clear();
}

/**
 * Return the exact instant forming price for `symbol` if active at `currentTime`,
 * snapped cleanly to `tickSize`. Returns `null` when no live intra-bar price is
 * active so callers fall back to the bar's settled close.
 */
export function getLiveExecutionPrice(
  symbol: string,
  currentTime: number,
  tickSize = 0.25,
): number | null {
  const cur = ticks.get(symbol);
  if (!cur || cur.replayTime !== currentTime) return null;
  if (!cur.paused && nowMs() - cur.updatedAt > 2500) return null;
  return snapPriceToTick(cur.price, tickSize);
}

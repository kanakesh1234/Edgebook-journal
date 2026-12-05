/* ------------------------------------------------------------------ */
/*  Candle loader — the ONE place that turns (symbol, timeframe,       */
/*  window) into candles.                                               */
/*                                                                      */
/*  cache → LSE (via /api/market-data) → local aggregation (2m/10m/2h)  */
/*  Never returns an empty result silently: `error` always explains.    */
/* ------------------------------------------------------------------ */

import { instrumentBySymbol } from '../instruments';
import { aggregateCandles } from '../engine/candle-aggregator';
import { cacheKey, getCachedCandles, setCachedCandles } from './cache';
import { MarketDataError, lseProvider } from './lse-provider';
import { planTimeframe, splitWindow, windowKey } from './timeframes';
import type { CandleData, CandleFetchMeta } from './types';

export interface LoadResult {
  symbol: string;
  candles: CandleData[];
  fromCache: boolean;
  meta: CandleFetchMeta | null;
  /** Set when candles is empty or the fetch failed — always human-readable. */
  error: string | null;
  /** Set when data loaded but may be incomplete. */
  warning: string | null;
}

export interface LoadOptions {
  /** Skip reading/writing the browser IndexedDB candle cache (used for throw-away journal replays). */
  skipCache?: boolean;
  /** Emits cumulative sorted candles after each chunk so large windows render in <10s while streaming the rest. */
  onChunk?: (partialCandles: CandleData[]) => void;
  /** Optional abort signal to halt background slices if the user leaves the session. */
  signal?: AbortSignal;
}

const NY = 'America/New_York';

function nyStamp(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NY, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso)) + ' ET';
}

function isWeekendNy(iso: string): boolean {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: NY, weekday: 'short' }).format(new Date(iso));
  return wd === 'Sat' || wd === 'Sun';
}

function describeEmpty(symbol: string, providerSymbol: string, startUtc: string, endUtc: string): string {
  const win = `${nyStamp(startUtc)} → ${nyStamp(endUtc)}`;
  const hint = isWeekendNy(startUtc)
    ? 'That start falls on a weekend — futures are closed.'
    : 'Likely a market holiday, the CME daily break (5–6 PM ET), or a date outside LSE\u2019s history.';
  const via = providerSymbol !== symbol ? ` (priced from ${providerSymbol})` : '';
  return `No ${symbol}${via} candles for ${win}. ${hint}`;
}

/** Waits (ms) before each client-side retry of a rate-limited / provider-error load. */
const RETRY_DELAYS_MS = [1500, 4000];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * One load per (symbol, timeframe, window) at a time. React StrictMode runs the session
 * effect twice in dev and the context-bar fetch can overlap the main one — without this each
 * of those was a separate burst against the data provider.
 */
const inFlight = new Map<string, Promise<LoadResult>>();

export function loadSymbolCandles(
  symbol: string,
  timeframe: string,
  startUtc: string,
  endUtc: string,
  opts?: LoadOptions,
): Promise<LoadResult> {
  const skip = opts?.skipCache ? '1' : '0';
  const key = `${symbol}|${timeframe}|${windowKey(startUtc, endUtc)}|${skip}`;
  // Only share an exact promise when the caller isn't attaching a fresh progressive stream callback.
  const existing = !opts?.onChunk ? inFlight.get(key) : undefined;
  if (existing) return existing;
  const p = loadOnce(symbol, timeframe, startUtc, endUtc, opts).finally(() => {
    if (inFlight.get(key) === p) inFlight.delete(key);
  });
  if (!opts?.onChunk) inFlight.set(key, p);
  return p;
}

async function fetchSlice(
  providerSymbol: string,
  fetchTf: string,
  startUtc: string,
  endUtc: string,
  skipCache: boolean,
): Promise<{ candles: CandleData[]; fromCache: boolean; meta: CandleFetchMeta | null; error?: string; fatal?: boolean }> {
  const key = cacheKey('lse', providerSymbol, windowKey(startUtc, endUtc), fetchTf);
  if (!skipCache) {
    const cached = await getCachedCandles(key);
    if (cached && cached.length > 0) return { candles: cached, fromCache: true, meta: null };
  }

  for (let attempt = 0; ; attempt++) {
    try {
      const { candles, meta } = await lseProvider.getCandlesWithMeta(providerSymbol, fetchTf, startUtc, endUtc);
      // Don't cache empty or truncated results — they'd be served forever.
      if (!skipCache && candles.length > 0 && !meta?.truncated) await setCachedCandles(key, candles);
      return { candles, fromCache: false, meta };
    } catch (err) {
      // Rate limit / provider hiccup: the server already retried; wait and try once or twice more
      // before surfacing "No data to replay".
      const retryable = err instanceof MarketDataError && err.retryable;
      if (retryable && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      const fatal = err instanceof MarketDataError && (err.status === 401 || err.status === 404 || err.status === 503);
      return {
        candles: [],
        fromCache: false,
        meta: null,
        error: err instanceof Error ? err.message : 'Failed to load market data.',
        fatal,
      };
    }
  }
}

async function loadOnce(
  symbol: string,
  timeframe: string,
  startUtc: string,
  endUtc: string,
  opts?: LoadOptions,
): Promise<LoadResult> {
  const providerSymbol = instrumentBySymbol(symbol)?.providerSymbol || symbol;
  const base = { symbol, fromCache: false, meta: null, warning: null } as const;
  const skipCache = Boolean(opts?.skipCache);

  const plan = planTimeframe(timeframe);
  if (!plan) {
    return { ...base, candles: [], error: `Timeframe "${timeframe}" is not supported.` };
  }

  const finish = (
    raw: CandleData[],
    fromCache: boolean,
    meta: CandleFetchMeta | null,
    extraWarning?: string | null,
    explicitError?: string | null,
  ): LoadResult => {
    const candles = plan.aggregateSecs ? aggregateCandles(raw, plan.aggregateSecs) : raw;
    const warnings = [
      meta?.truncated ? 'The data provider cut this window short — shorten the date range for complete candles.' : null,
      extraWarning ?? null,
    ].filter((w): w is string => Boolean(w));
    return {
      symbol,
      candles,
      fromCache,
      meta,
      warning: warnings.length ? warnings.join(' ') : null,
      error: candles.length === 0 ? (explicitError || describeEmpty(symbol, providerSymbol, startUtc, endUtc)) : null,
    };
  };

  let slices = splitWindow(startUtc, endUtc, plan.fetchTf);
  if (slices.length === 0) {
    return { ...base, candles: [], error: 'The end must be after the start.' };
  }

  // For multi-month / large 1m ranges with streaming enabled, split slice 0 into an instant
  // initial 7-day chunk so the chart renders rapidly (<10s) before fetching later months.
  if (opts?.onChunk && plan.fetchTf === '1m') {
    const first = slices[0];
    const s0 = Date.parse(first.startUtc);
    const e0 = Date.parse(first.endUtc);
    const INITIAL_CHUNK_MS = 7 * 86400_000;
    if (Number.isFinite(s0) && Number.isFinite(e0) && e0 - s0 > INITIAL_CHUNK_MS) {
      const splitIso = new Date(s0 + INITIAL_CHUNK_MS).toISOString();
      slices = [
        { startUtc: first.startUtc, endUtc: splitIso },
        { startUtc: splitIso, endUtc: first.endUtc },
        ...slices.slice(1),
      ];
    }
  }

  if (slices.length === 1) {
    const res = await fetchSlice(providerSymbol, plan.fetchTf, slices[0].startUtc, slices[0].endUtc, skipCache);
    if (res.error && res.candles.length === 0) {
      return { ...base, candles: [], error: res.error };
    }
    const done = finish(res.candles, res.fromCache, res.meta);
    if (done.candles.length > 0) opts?.onChunk?.(done.candles);
    return done;
  }

  // Multi-slice window (e.g. full year at 1m): fetch chunks sequentially, emit partial progress immediately.
  const byTime = new Map<number, CandleData>();
  let allFromCache = true;
  let anyTruncated = false;
  let failedSlices = 0;
  let firstError: string | null = null;
  let totalChunks = 0;
  let totalUpstream = 0;

  for (const s of slices) {
    if (opts?.signal?.aborted) break;
    const res = await fetchSlice(providerSymbol, plan.fetchTf, s.startUtc, s.endUtc, skipCache);
    if (opts?.signal?.aborted) break;
    if (res.fatal) {
      if (byTime.size === 0) {
        return { ...base, candles: [], error: res.error ?? 'Failed to load market data.' };
      }
      failedSlices++;
      break;
    }
    if (!res.fromCache) allFromCache = false;
    if (res.meta?.truncated) anyTruncated = true;
    totalChunks += res.meta?.chunks ?? 0;
    totalUpstream += res.meta?.upstreamRows ?? res.candles.length;
    if (res.error) {
      failedSlices++;
      if (!firstError) firstError = res.error;
      continue;
    }
    for (const c of res.candles) byTime.set(c.time, c);
    if (opts?.onChunk && byTime.size > 0) {
      const partialSorted = [...byTime.values()].sort((a, b) => a.time - b.time);
      const projected = plan.aggregateSecs ? aggregateCandles(partialSorted, plan.aggregateSecs) : partialSorted;
      opts.onChunk(projected);
    }
  }

  const merged = [...byTime.values()].sort((a, b) => a.time - b.time);
  const meta: CandleFetchMeta = {
    symbol,
    providerSymbol,
    timeframe: plan.fetchTf,
    start: startUtc,
    end: endUtc,
    chunks: totalChunks,
    upstreamRows: totalUpstream,
    returned: merged.length,
    truncated: anyTruncated,
    firstTime: merged[0]?.time ?? null,
    lastTime: merged[merged.length - 1]?.time ?? null,
  };
  const partialWarning =
    merged.length > 0 && failedSlices > 0
      ? 'Some dates could not be loaded — retry to fill gaps.'
      : null;

  return finish(merged, allFromCache, meta, partialWarning, merged.length === 0 ? firstError : null);
}

/** Index of the last candle with time <= t, or -1. Candles must be sorted. */
export function lastIndexAtOrBefore(candles: CandleData[], t: number): number {
  let lo = 0, hi = candles.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/**
 * Where the replay clock should sit after a (re)load:
 *  - fresh session (0) or a position outside the loaded range → first candle
 *  - otherwise keep the user's position (resume / timeframe switch),
 *    snapped to a real candle.
 */
export function resolveClock(candles: CandleData[], currentTime: number): number {
  if (candles.length === 0) return currentTime;
  const first = candles[0].time;
  const last = candles[candles.length - 1].time;
  if (!currentTime || currentTime < first || currentTime > last) return first;
  const i = lastIndexAtOrBefore(candles, currentTime);
  return i >= 0 ? candles[i].time : first;
}

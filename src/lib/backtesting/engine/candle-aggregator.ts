/* ------------------------------------------------------------------ */
/*  Candle aggregator — builds coarser timeframes from finer ones      */
/*                                                                      */
/*  Never re-fetches: always aggregates from the highest resolution    */
/*  data already in cache. OHLCV construction is mathematically        */
/*  correct: O=first.open, H=max(highs), L=min(lows), C=last.close,   */
/*  V=sum(volumes).                                                    */
/* ------------------------------------------------------------------ */

import type { CandleData } from '../data/types';
import type { Timeframe } from '../types';

/** Parse a timeframe string into seconds. */
export function timeframeToSeconds(tf: string): number {
  const match = /^(\d+)(s|m|h|D|W)$/i.exec(tf);
  if (!match) return 60; // default 1m
  const n = Number(match[1]);
  switch (match[2].toUpperCase()) {
    case 'S': return n;
    case 'M': return n * 60;
    case 'H': return n * 3600;
    case 'D': return n * 86400;
    case 'W': return n * 604800;
    default: return 60;
  }
}

/**
 * Aggregate finer candles into a coarser timeframe.
 * Input candles MUST be sorted chronologically.
 */
export function aggregateCandles(
  candles: CandleData[],
  targetTimeframeSecs: number,
): CandleData[] {
  if (candles.length === 0) return [];
  if (targetTimeframeSecs <= 0) return candles;

  const result: CandleData[] = [];
  let bucket: CandleData[] = [];
  let bucketStart = Math.floor(candles[0].time / targetTimeframeSecs) * targetTimeframeSecs;

  for (const candle of candles) {
    const cBucket = Math.floor(candle.time / targetTimeframeSecs) * targetTimeframeSecs;
    if (cBucket !== bucketStart && bucket.length > 0) {
      result.push(mergeBucket(bucket, bucketStart));
      bucket = [];
      bucketStart = cBucket;
    }
    bucket.push(candle);
  }

  if (bucket.length > 0) {
    result.push(mergeBucket(bucket, bucketStart));
  }

  return result;
}

export function mergeBucket(bucket: CandleData[], bucketTime: number): CandleData {
  let high = bucket[0].high;
  let low = bucket[0].low;
  let volume = 0;
  for (let i = 0; i < bucket.length; i++) {
    const c = bucket[i];
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
    volume += c.volume;
  }
  return {
    time: bucketTime,
    open: bucket[0].open,
    high,
    low,
    close: bucket[bucket.length - 1].close,
    volume,
  };
}

/**
 * Binary-search the last index in ascending candles whose `time <= t` (-1 if none).
 */
export function candleIdxAtOrBefore(candles: readonly CandleData[], t: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export interface ProjectedTimeframeBase {
  combined1m: CandleData[];
  fullAgg: CandleData[];
  allTimes: number[];
  targetTf: Timeframe;
}

/**
 * Precompute the full aggregated array + timeline for `[history1m, base1m, dailyHistory]`
 * once when source arrays or timeframe change, so per-tick slicing at `currentTime`
 * stays O(log N) without re-aggregating full-year datasets on every bar.
 */
export function buildProjectedTimeframeBase(
  base1m: readonly CandleData[],
  history1m: readonly CandleData[],
  dailyHistory: readonly CandleData[],
  targetTf: Timeframe,
  hourlyHistory: readonly CandleData[] = [],
): ProjectedTimeframeBase {
  const firstBaseTime = base1m.length > 0 ? base1m[0].time : Infinity;
  const combined1m: CandleData[] = [];
  for (let i = 0; i < history1m.length; i++) {
    if (history1m[i].time < firstBaseTime) combined1m.push(history1m[i]);
  }
  for (let i = 0; i < base1m.length; i++) {
    combined1m.push(base1m[i]);
  }

  const sec = timeframeToSeconds(targetTf);
  if (sec <= 60) {
    return {
      combined1m,
      fullAgg: combined1m,
      allTimes: combined1m.map((c) => c.time),
      targetTf,
    };
  }

  const agg = aggregateCandles(combined1m, sec);
  let fullAgg = agg;
  const firstKnownTime = combined1m.length > 0 ? combined1m[0].time : firstBaseTime;

  if (targetTf === '1D' && dailyHistory.length > 0) {
    const first1mDayBucket = Number.isFinite(firstKnownTime) ? Math.floor(firstKnownTime / 86400) * 86400 : Infinity;
    const firstReplayDayBucket = Number.isFinite(firstBaseTime) ? Math.floor(firstBaseTime / 86400) * 86400 : Infinity;
    const cutoff = Math.min(first1mDayBucket, firstReplayDayBucket);
    const prefix: CandleData[] = [];
    for (let i = 0; i < dailyHistory.length; i++) {
      if (dailyHistory[i].time < cutoff) prefix.push(dailyHistory[i]);
    }
    if (prefix.length > 0) fullAgg = [...prefix, ...agg];
  } else if (sec >= 3600 && sec < 86400 && hourlyHistory.length > 0) {
    const first1mBucket = Number.isFinite(firstKnownTime) ? Math.floor(firstKnownTime / sec) * sec : Infinity;
    const firstReplayBucket = Number.isFinite(firstBaseTime) ? Math.floor(firstBaseTime / sec) * sec : Infinity;
    const cutoff = Math.min(first1mBucket, firstReplayBucket);
    const hourlyAgg = sec === 3600 ? hourlyHistory : aggregateCandles([...hourlyHistory], sec);
    const prefix: CandleData[] = [];
    for (let i = 0; i < hourlyAgg.length; i++) {
      if (hourlyAgg[i].time < cutoff) prefix.push(hourlyAgg[i]);
    }
    if (prefix.length > 0) fullAgg = [...prefix, ...agg];
  }

  return {
    combined1m,
    fullAgg,
    allTimes: fullAgg.map((c) => c.time),
    targetTf,
  };
}

/**
 * O(log N) per-tick projection from `buildProjectedTimeframeBase` capped strictly
 * at `currentTime` with live forming-bar OHLCV reconstruction and zero future leak.
 */
export function sliceProjectedCandles(
  base: ProjectedTimeframeBase,
  currentTime: number,
): CandleData[] {
  const sec = timeframeToSeconds(base.targetTf);
  if (sec <= 60) {
    const idx = candleIdxAtOrBefore(base.combined1m, currentTime);
    return idx >= 0 ? base.combined1m.slice(0, idx + 1) : [];
  }

  const curBucket = Math.floor(currentTime / sec) * sec;
  const doneIdx = candleIdxAtOrBefore(base.fullAgg, curBucket - 1);
  const completed = doneIdx >= 0 ? base.fullAgg.slice(0, doneIdx + 1) : [];

  const endIdx = candleIdxAtOrBefore(base.combined1m, currentTime);
  if (endIdx < 0) return completed;
  const beforeBucketIdx = candleIdxAtOrBefore(base.combined1m, curBucket - 1);
  const startIdx = beforeBucketIdx + 1;
  if (startIdx <= endIdx && base.combined1m[startIdx].time >= curBucket) {
    const forming = mergeBucket(base.combined1m.slice(startIdx, endIdx + 1), curBucket);
    return [...completed, forming];
  }
  return completed;
}

/**
 * Project a symbol's base 1m replay candles (+ left-side context history) onto
 * any `>= 1m` target timeframe capped strictly at `currentTime` (zero future leak).
 */
export function projectCandlesForTimeframe(
  base1m: readonly CandleData[],
  history1m: readonly CandleData[],
  dailyHistory: readonly CandleData[],
  targetTf: Timeframe,
  currentTime: number,
): CandleData[] {
  const base = buildProjectedTimeframeBase(base1m, history1m, dailyHistory, targetTf);
  return sliceProjectedCandles(base, currentTime);
}

/**
 * Given 1m candles and a target timeframe, determine whether we can
 * aggregate locally or need to fetch from the provider.
 */
export function canAggregateLocally(sourceResolution: string, targetResolution: string): boolean {
  const sourceSecs = timeframeToSeconds(sourceResolution);
  const targetSecs = timeframeToSeconds(targetResolution);
  // Can aggregate if target is coarser (>= source) and evenly divisible
  return targetSecs >= sourceSecs && targetSecs % sourceSecs === 0;
}

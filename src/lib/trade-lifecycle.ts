import { pointValueForSymbol } from "./stop-trail";
import type { TradeDirection } from "./types";

export type TradeEventType =
  | "entry"
  | "sl_move"
  | "sl_cancel"
  | "tp_move"
  | "tp_cancel"
  | "partial_exit"
  | "final_exit";

export type TradeLifecycleSource = "tradingview" | "vest" | "manual";

export type TradeExitHow = "tp" | "sl" | "trailed-sl" | "breakeven" | "manual";

export interface TradeLifecycleEvent {
  /** Deterministic idempotent key so replays/reconnects never duplicate events. */
  id: string;
  /** Monotonic sequence number within the trade. */
  seq: number;
  type: TradeEventType;
  /** UTC epoch milliseconds (real moment user acted, not delayed bar time). */
  at: number;
  /** America/New_York wall clock time (HH:mm:ss). */
  nyTime: string;
  /** Primary price for this event (entry, new SL, new TP, fill price, exit price). */
  price: number;
  /** Position or fill quantity (contracts / shares / units). */
  qty?: number | null;
  source: TradeLifecycleSource;

  // Entry fields
  direction?: TradeDirection | null;
  initialSl?: number | null;
  initialTp?: number | null;
  initialRiskPoints?: number | null;
  initialRiskDollars?: number | null;
  initialRiskR?: number | null;

  // SL / TP move & cancel fields
  oldPrice?: number | null;
  distanceMoved?: number | null;
  gapToMarket?: number | null;
  marketPrice?: number | null;
  msSinceEntry?: number | null;
  msSincePrev?: number | null;
  trailSeq?: number | null;
  trailCount?: number | null;

  // Partial & Final exit fields
  remainingQty?: number | null;
  positionPct?: number | null;
  realizedPnl?: number | null;
  rAtTime?: number | null;
  distToSl?: number | null;
  distToTp?: number | null;
  exitHow?: TradeExitHow | null;

  // Optional non-blocking reason (captured via quick-pick or edited later in Autopsy)
  reasonKey?: string | null;
  reasonNote?: string | null;
}

/** Compact per-minute price sample for MFE/MAE & post-exit/post-partial continuation. */
export interface PriceSample {
  /** Bucket start UTC epoch ms (floored to minute). */
  t: number;
  /** High price in bucket. */
  h: number;
  /** Low price in bucket. */
  l: number;
  /** Last / close price in bucket. */
  c: number;
  /** Optional open price in bucket. */
  o?: number;
}

export interface CounterfactualOutcome {
  /** Counterfactual P&L ($) for this partial's quantity if NOT closed early. */
  pnl: number;
  /** Actual partial P&L minus counterfactual P&L ($). Positive = taking the partial helped. */
  netEffectDollars: number;
  /** Net effect expressed in initial R units (null if initial risk unknown). */
  netEffectR: number | null;
}

export interface PartialEvaluation {
  eventId: string;
  at: number;
  nyTime: string;
  price: number;
  qty: number;
  /** Percentage of original position closed by this partial (0–100). */
  positionPct: number | null;
  /** Remaining open quantity right after this partial. */
  remainingQty: number | null;
  /** Milliseconds from this partial until final exit. */
  msToFinalExit: number | null;
  realizedPnl: number;
  rAtTime: number | null;
  reasonKey?: string | null;
  reasonNote?: string | null;
  bestPriceAfter: number | null;
  worstPriceAfter: number | null;
  ifHeldToFinalExit: CounterfactualOutcome | null;
  ifHeldToTp: CounterfactualOutcome | null;
  ifStoppedAtSl: CounterfactualOutcome | null;
  bestPossiblePnl: number | null;
  /** Best possible P&L minus actual realized P&L for this partial ($). */
  leftOnTableDollars: number | null;
  leftOnTableR: number | null;
}

export interface PostExitContinuation {
  windowMinutes: number;
  sampleCount: number;
  bestPriceAfterExit: number | null;
  worstPriceAfterExit: number | null;
  /** Points price continued in trade direction after final exit (>= 0). */
  continuationPoints: number | null;
  continuationDollars: number | null;
  continuationR: number | null;
  /** Points price reversed against trade direction after final exit (>= 0). */
  reversalPoints: number | null;
  source: "live" | "candles";
}

export interface HoldTimeAnalysis {
  totalHoldMs: number | null;
  timeToFirstTrailMs: number | null;
  timeBetweenTrailsMs: number[];
  avgTimeBetweenTrailsMs: number | null;
  partialToFinalExitMs: Array<{ eventId: string; nyTime: string; ms: number }>;
  /** Estimated ms spent in profit from pricePath samples (delayed-data based). */
  timeInProfitMs: number | null;
  /** Estimated ms spent underwater from pricePath samples (delayed-data based). */
  timeUnderwaterMs: number | null;
}

export interface TradeLifecycleMetrics {
  initialSl: number | null;
  initialTp: number | null;
  initialRiskPoints: number | null;
  initialRiskDollars: number | null;
  trailCount: number;
  slCancelCount: number;
  tpMoveCount: number;
  tpCancelCount: number;
  partialCount: number;
  exitHow: TradeExitHow | null;
  mfePoints: number | null;
  mfeDollars: number | null;
  mfeR: number | null;
  mfePrice: number | null;
  mfeAt: number | null;
  maePoints: number | null;
  maeDollars: number | null;
  maeR: number | null;
  maePrice: number | null;
  maeAt: number | null;
  holdTime: HoldTimeAnalysis;
  /** True when price-path-dependent metrics (MFE/MAE, left-on-the-table, time in profit/underwater) derive from delayed/indicative TradingView data. */
  delayedDataBased: boolean;
  partialEvaluations: PartialEvaluation[];
  totalPartialNetEffectDollars: number | null;
  totalPartialNetEffectR: number | null;
  totalLeftOnTableDollars: number | null;
  totalLeftOnTableR: number | null;
  postExitContinuation: PostExitContinuation | null;
}

export const SL_MOVE_REASONS = [
  { key: "breakeven", label: "Breakeven" },
  { key: "structure", label: "Structure" },
  { key: "lock-profit", label: "Lock profit" },
  { key: "tighten", label: "Tighten risk" },
  { key: "widen", label: "Widen room" },
] as const;

export const PARTIAL_EXIT_REASONS = [
  { key: "key-level", label: "Key level" },
  { key: "scale-out", label: "Planned scale" },
  { key: "lock-profit", label: "Lock profit" },
  { key: "momentum-fade", label: "Momentum fade" },
  { key: "risk-off", label: "Risk off" },
] as const;

export function reasonLabelFor(type: TradeEventType, key?: string | null): string | null {
  if (!key) return null;
  const list = type === "partial_exit" ? PARTIAL_EXIT_REASONS : SL_MOVE_REASONS;
  return list.find((r) => r.key === key)?.label ?? key;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function formatNyTimeWithSec(at: number): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at));
    let hh = parts.find((p) => p.type === "hour")?.value ?? "00";
    if (hh === "24") hh = "00";
    const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
    const ss = parts.find((p) => p.type === "second")?.value ?? "00";
    return `${hh.padStart(2, "0")}:${mm.padStart(2, "0")}:${ss.padStart(2, "0")}`;
  } catch {
    return "00:00:00";
  }
}

export function makeLifecycleEventId(
  type: TradeEventType,
  at: number,
  price: number,
  extra?: string | number | null,
): string {
  const p = Number.isFinite(price) ? r4(price) : 0;
  const suffix = extra != null && String(extra).trim() !== "" ? `:${String(extra).trim()}` : "";
  return `${type}:${Math.round(at)}:${p}${suffix}`;
}

/**
 * Idempotently merge append-only lifecycle events, preserving user-entered reasons
 * and enforcing strict chronological ordering (at asc, seq asc).
 */
export function mergeLifecycleEvents(
  existing: TradeLifecycleEvent[] | undefined | null,
  incoming: TradeLifecycleEvent[] | undefined | null,
): TradeLifecycleEvent[] {
  const byId = new Map<string, TradeLifecycleEvent>();
  for (const ev of existing ?? []) {
    if (!ev || !ev.id) continue;
    byId.set(ev.id, ev);
  }
  for (const ev of incoming ?? []) {
    if (!ev || !ev.id) continue;
    const prev = byId.get(ev.id);
    if (!prev) {
      byId.set(ev.id, ev);
    } else {
      byId.set(ev.id, {
        ...prev,
        ...ev,
        reasonKey: ev.reasonKey ?? prev.reasonKey ?? null,
        reasonNote: ev.reasonNote ?? prev.reasonNote ?? null,
      });
    }
  }
  const sorted = Array.from(byId.values()).sort((a, b) => {
    if (a.at !== b.at) return a.at - b.at;
    return a.seq - b.seq;
  });
  return sorted.map((ev, idx) => ({ ...ev, seq: idx + 1 }));
}

export function patchLifecycleEventReason(
  events: TradeLifecycleEvent[],
  eventId: string,
  reasonKey: string | null,
  reasonNote: string | null,
): TradeLifecycleEvent[] {
  return events.map((ev) =>
    ev.id === eventId
      ? {
          ...ev,
          reasonKey: reasonKey || null,
          reasonNote: reasonNote?.trim() || null,
        }
      : ev,
  );
}

/**
 * Merge compact per-minute price samples (deduplicated by minute bucket `t`),
 * keeping max high, min low, and latest close.
 */
export function mergePriceSamples(
  existing: PriceSample[] | undefined | null,
  incoming: PriceSample[] | undefined | null,
  maxSamples = 720,
): PriceSample[] {
  const byMinute = new Map<number, PriceSample>();
  const ingest = (list?: PriceSample[] | null) => {
    for (const s of list ?? []) {
      if (!s || !Number.isFinite(s.t) || !Number.isFinite(s.h) || !Number.isFinite(s.l) || !Number.isFinite(s.c)) {
        continue;
      }
      const bucket = Math.floor(s.t / 60_000) * 60_000;
      const prev = byMinute.get(bucket);
      if (!prev) {
        byMinute.set(bucket, { t: bucket, h: s.h, l: s.l, c: s.c, ...(s.o != null ? { o: s.o } : {}) });
      } else {
        byMinute.set(bucket, {
          t: bucket,
          o: prev.o ?? s.o,
          h: Math.max(prev.h, s.h),
          l: Math.min(prev.l, s.l),
          c: s.c,
        });
      }
    }
  };
  ingest(existing);
  ingest(incoming);
  const sorted = Array.from(byMinute.values()).sort((a, b) => a.t - b.t);
  return sorted.length > maxSamples ? sorted.slice(-maxSamples) : sorted;
}

/** Convert `/api/market-data` candle rows into compact `PriceSample[]` within `[startMs, endMs]`. */
export function samplesFromCandles(
  candles: { time: number; open: number; high: number; low: number; close: number }[],
  startMs: number,
  endMs: number,
): PriceSample[] {
  const out: PriceSample[] = [];
  for (const c of candles) {
    const tMs = c.time < 1e12 ? c.time * 1000 : c.time;
    if (tMs < startMs || tMs > endMs) continue;
    out.push({
      t: Math.floor(tMs / 60_000) * 60_000,
      o: c.open,
      h: c.high,
      l: c.low,
      c: c.close,
    });
  }
  return mergePriceSamples([], out);
}

export function computeTradeLifecycleMetrics(params: {
  instrument?: string | null;
  direction?: TradeDirection | null;
  entryPrice?: number | null;
  exitPrice?: number | null;
  quantity?: number | null;
  initialSl?: number | null;
  initialTp?: number | null;
  events?: TradeLifecycleEvent[] | null;
  pricePath?: PriceSample[] | null;
  postExitPath?: PriceSample[] | null;
  postExitWindowMinutes?: number;
  postExitSource?: "live" | "candles";
  delayedDataBased?: boolean;
}): TradeLifecycleMetrics {
  const events = mergeLifecycleEvents([], params.events);
  const pricePath = mergePriceSamples([], params.pricePath);
  const postExitPath = mergePriceSamples([], params.postExitPath);
  const ptVal = pointValueForSymbol(params.instrument);

  const entryEv = events.find((e) => e.type === "entry") ?? null;
  const finalEv = [...events].reverse().find((e) => e.type === "final_exit") ?? null;
  const direction = params.direction ?? entryEv?.direction ?? null;
  const isLong = direction === "long";
  const sign = direction === "long" ? 1 : direction === "short" ? -1 : 0;

  const entryPrice = params.entryPrice ?? entryEv?.price ?? null;
  const exitPrice = params.exitPrice ?? finalEv?.price ?? null;
  const totalQty = params.quantity ?? entryEv?.qty ?? 1;

  const slMoves = events.filter((e) => e.type === "sl_move");
  const firstSlMove = slMoves[0];
  const initialSl = params.initialSl ?? entryEv?.initialSl ?? firstSlMove?.oldPrice ?? null;
  const firstTpMove = events.find((e) => e.type === "tp_move");
  const initialTp = params.initialTp ?? entryEv?.initialTp ?? firstTpMove?.oldPrice ?? null;

  const initialRiskPoints =
    entryPrice != null && initialSl != null && Math.abs(entryPrice - initialSl) > 0
      ? r4(Math.abs(entryPrice - initialSl))
      : null;
  const initialRiskDollars =
    initialRiskPoints != null && totalQty > 0 ? r2(initialRiskPoints * totalQty * ptVal) : null;

  const riskPerUnitDollars =
    initialRiskPoints != null ? initialRiskPoints * ptVal : null;

  const trailCount = slMoves.length;
  const slCancelCount = events.filter((e) => e.type === "sl_cancel").length;
  const tpMoveCount = events.filter((e) => e.type === "tp_move").length;
  const tpCancelCount = events.filter((e) => e.type === "tp_cancel").length;
  const partialEvents = events.filter((e) => e.type === "partial_exit");
  const exitHow = finalEv?.exitHow ?? null;

  // MFE / MAE + time in profit vs underwater from during-trade pricePath
  let mfePoints: number | null = null;
  let mfePrice: number | null = null;
  let mfeAt: number | null = null;
  let maePoints: number | null = null;
  let maePrice: number | null = null;
  let maeAt: number | null = null;
  let timeInProfitMs: number | null = null;
  let timeUnderwaterMs: number | null = null;

  if (entryPrice != null && sign !== 0 && pricePath.length > 0) {
    let profitBuckets = 0;
    let underwaterBuckets = 0;
    for (const s of pricePath) {
      const favPrice = isLong ? s.h : s.l;
      const advPrice = isLong ? s.l : s.h;
      const favPts = (favPrice - entryPrice) * sign;
      const advPts = (entryPrice - advPrice) * sign;
      if (favPts > 0 && (mfePoints === null || favPts > mfePoints)) {
        mfePoints = r4(favPts);
        mfePrice = favPrice;
        mfeAt = s.t;
      }
      if (advPts > 0 && (maePoints === null || advPts > maePoints)) {
        maePoints = r4(advPts);
        maePrice = advPrice;
        maeAt = s.t;
      }
      const closeDiff = (s.c - entryPrice) * sign;
      if (closeDiff > 0) profitBuckets++;
      else if (closeDiff < 0) underwaterBuckets++;
    }
    const totalHoldRef =
      entryEv && finalEv && finalEv.at >= entryEv.at ? finalEv.at - entryEv.at : null;
    const totalBuckets = profitBuckets + underwaterBuckets;
    if (totalBuckets > 0) {
      if (totalHoldRef != null && totalHoldRef > 0) {
        timeInProfitMs = Math.round((profitBuckets / totalBuckets) * totalHoldRef);
        timeUnderwaterMs = Math.max(0, totalHoldRef - timeInProfitMs);
      } else {
        timeInProfitMs = profitBuckets * 60_000;
        timeUnderwaterMs = underwaterBuckets * 60_000;
      }
    }
  }

  // Hold-time analysis
  const totalHoldMs =
    entryEv && finalEv && finalEv.at >= entryEv.at ? finalEv.at - entryEv.at : null;
  const timeToFirstTrailMs =
    entryEv && slMoves.length > 0 && slMoves[0]!.at >= entryEv.at
      ? slMoves[0]!.at - entryEv.at
      : null;
  const timeBetweenTrailsMs: number[] = [];
  for (let i = 1; i < slMoves.length; i++) {
    const diff = slMoves[i]!.at - slMoves[i - 1]!.at;
    if (diff >= 0) timeBetweenTrailsMs.push(diff);
  }
  const avgTimeBetweenTrailsMs =
    timeBetweenTrailsMs.length > 0
      ? Math.round(timeBetweenTrailsMs.reduce((a, b) => a + b, 0) / timeBetweenTrailsMs.length)
      : null;

  const partialToFinalExitMs: Array<{ eventId: string; nyTime: string; ms: number }> = [];
  if (finalEv) {
    for (const pe of partialEvents) {
      if (finalEv.at >= pe.at) {
        partialToFinalExitMs.push({ eventId: pe.id, nyTime: pe.nyTime, ms: finalEv.at - pe.at });
      }
    }
  }

  const holdTime: HoldTimeAnalysis = {
    totalHoldMs,
    timeToFirstTrailMs,
    timeBetweenTrailsMs,
    avgTimeBetweenTrailsMs,
    partialToFinalExitMs,
    timeInProfitMs,
    timeUnderwaterMs,
  };

  const mfeDollars = mfePoints != null ? r2(mfePoints * totalQty * ptVal) : null;
  const mfeR = mfePoints != null && initialRiskPoints ? r2(mfePoints / initialRiskPoints) : null;
  const maeDollars = maePoints != null ? r2(maePoints * totalQty * ptVal) : null;
  const maeR = maePoints != null && initialRiskPoints ? r2(maePoints / initialRiskPoints) : null;

  // Combined timeline samples for post-partial evaluation (in-trade + post-exit)
  const combinedPath = mergePriceSamples(pricePath, postExitPath);

  // Track active TP / SL at each timestamp for counterfactuals
  const latestTpPrice = (() => {
    let cur = initialTp;
    for (const ev of events) {
      if (ev.type === "tp_move") cur = ev.price;
      if (ev.type === "tp_cancel") cur = null;
    }
    return cur;
  })();
  const latestSlPrice = (() => {
    let cur = initialSl;
    for (const ev of events) {
      if (ev.type === "sl_move") cur = ev.price;
      if (ev.type === "sl_cancel") cur = null;
    }
    return cur;
  })();

  const makeCounterfactual = (
    actualPnl: number,
    targetPrice: number | null,
    qty: number,
  ): CounterfactualOutcome | null => {
    if (entryPrice == null || targetPrice == null || sign === 0 || qty <= 0) return null;
    const cfPnl = r2((targetPrice - entryPrice) * sign * qty * ptVal);
    const netEffectDollars = r2(actualPnl - cfPnl);
    const sliceRisk = riskPerUnitDollars != null ? riskPerUnitDollars * qty : null;
    const netEffectR = sliceRisk && sliceRisk > 0 ? r2(netEffectDollars / sliceRisk) : null;
    return { pnl: cfPnl, netEffectDollars, netEffectR };
  };

  let runningRemaining = totalQty;
  const partialEvaluations: PartialEvaluation[] = partialEvents.map((pe) => {
    const qty = pe.qty ?? 1;
    runningRemaining = pe.remainingQty != null ? pe.remainingQty : Math.max(0, runningRemaining - qty);
    const positionPct =
      pe.positionPct != null
        ? r2(pe.positionPct)
        : totalQty > 0
          ? r2((qty / totalQty) * 100)
          : null;
    const msToFinalExit = finalEv && finalEv.at >= pe.at ? finalEv.at - pe.at : null;

    const actualPnl =
      pe.realizedPnl != null
        ? r2(pe.realizedPnl)
        : entryPrice != null && sign !== 0
          ? r2((pe.price - entryPrice) * sign * qty * ptVal)
          : 0;
    const sliceRisk = riskPerUnitDollars != null ? riskPerUnitDollars * qty : null;
    const rAtTime =
      pe.rAtTime != null
        ? r2(pe.rAtTime)
        : sliceRisk && sliceRisk > 0
          ? r2(actualPnl / sliceRisk)
          : null;

    let bestPriceAfter: number | null = null;
    let worstPriceAfter: number | null = null;
    const peBucket = Math.floor(pe.at / 60_000) * 60_000;
    const afterSamples = combinedPath.filter((s) => s.t >= peBucket);
    const afterPrices: number[] = [];
    for (const s of afterSamples) {
      afterPrices.push(s.h, s.l);
    }
    for (const ev of events) {
      if (ev.at > pe.at && (ev.type === "partial_exit" || ev.type === "final_exit")) {
        afterPrices.push(ev.price);
      }
    }
    if (afterPrices.length > 0 && sign !== 0) {
      bestPriceAfter = isLong ? Math.max(...afterPrices) : Math.min(...afterPrices);
      worstPriceAfter = isLong ? Math.min(...afterPrices) : Math.max(...afterPrices);
    }

    const ifHeldToFinalExit = makeCounterfactual(actualPnl, exitPrice, qty);
    const ifHeldToTp = makeCounterfactual(actualPnl, latestTpPrice ?? initialTp, qty);
    const ifStoppedAtSl = makeCounterfactual(actualPnl, latestSlPrice ?? initialSl, qty);

    const bestPossiblePnl =
      entryPrice != null && bestPriceAfter != null && sign !== 0
        ? r2((bestPriceAfter - entryPrice) * sign * qty * ptVal)
        : null;
    const leftOnTableDollars =
      bestPossiblePnl != null ? r2(Math.max(0, bestPossiblePnl - actualPnl)) : null;
    const leftOnTableR =
      leftOnTableDollars != null && sliceRisk && sliceRisk > 0
        ? r2(leftOnTableDollars / sliceRisk)
        : null;

    return {
      eventId: pe.id,
      at: pe.at,
      nyTime: pe.nyTime,
      price: pe.price,
      qty,
      positionPct,
      remainingQty: runningRemaining,
      msToFinalExit,
      realizedPnl: actualPnl,
      rAtTime,
      reasonKey: pe.reasonKey ?? null,
      reasonNote: pe.reasonNote ?? null,
      bestPriceAfter,
      worstPriceAfter,
      ifHeldToFinalExit,
      ifHeldToTp,
      ifStoppedAtSl,
      bestPossiblePnl,
      leftOnTableDollars,
      leftOnTableR,
    };
  });

  const totalPartialNetEffectDollars =
    partialEvaluations.some((p) => p.ifHeldToFinalExit != null)
      ? r2(
          partialEvaluations.reduce(
            (sum, p) => sum + (p.ifHeldToFinalExit?.netEffectDollars ?? 0),
            0,
          ),
        )
      : null;
  const totalPartialNetEffectR =
    totalPartialNetEffectDollars != null && initialRiskDollars && initialRiskDollars > 0
      ? r2(totalPartialNetEffectDollars / initialRiskDollars)
      : null;
  const totalLeftOnTableDollars =
    partialEvaluations.some((p) => p.leftOnTableDollars != null)
      ? r2(partialEvaluations.reduce((sum, p) => sum + (p.leftOnTableDollars ?? 0), 0))
      : null;
  const totalLeftOnTableR =
    totalLeftOnTableDollars != null && initialRiskDollars && initialRiskDollars > 0
      ? r2(totalLeftOnTableDollars / initialRiskDollars)
      : null;

  // Post-exit continuation
  let postExitContinuation: PostExitContinuation | null = null;
  if (exitPrice != null && sign !== 0 && postExitPath.length > 0) {
    const highs = postExitPath.map((s) => s.h);
    const lows = postExitPath.map((s) => s.l);
    const bestPriceAfterExit = isLong ? Math.max(...highs) : Math.min(...lows);
    const worstPriceAfterExit = isLong ? Math.min(...lows) : Math.max(...highs);
    const contPts = Math.max(0, (bestPriceAfterExit - exitPrice) * sign);
    const revPts = Math.max(0, (exitPrice - worstPriceAfterExit) * sign);
    const contDollars = r2(contPts * totalQty * ptVal);
    const contR = initialRiskPoints ? r2(contPts / initialRiskPoints) : null;

    postExitContinuation = {
      windowMinutes: params.postExitWindowMinutes ?? 30,
      sampleCount: postExitPath.length,
      bestPriceAfterExit,
      worstPriceAfterExit,
      continuationPoints: r4(contPts),
      continuationDollars: contDollars,
      continuationR: contR,
      reversalPoints: r4(revPts),
      source: params.postExitSource ?? "live",
    };
  }

  const delayedDataBased =
    params.delayedDataBased ??
    (events.some((e) => e.source === "tradingview") ||
      pricePath.length > 0 ||
      postExitPath.length > 0);

  return {
    initialSl,
    initialTp,
    initialRiskPoints,
    initialRiskDollars,
    trailCount,
    slCancelCount,
    tpMoveCount,
    tpCancelCount,
    partialCount: partialEvents.length,
    exitHow,
    mfePoints,
    mfeDollars,
    mfeR,
    mfePrice,
    mfeAt,
    maePoints,
    maeDollars,
    maeR,
    maePrice,
    maeAt,
    holdTime,
    delayedDataBased,
    partialEvaluations,
    totalPartialNetEffectDollars,
    totalPartialNetEffectR,
    totalLeftOnTableDollars,
    totalLeftOnTableR,
    postExitContinuation,
  };
}

import assert from "node:assert/strict";
import {
  computeTradeLifecycleMetrics,
  makeLifecycleEventId,
  mergeLifecycleEvents,
  mergePriceSamples,
  patchLifecycleEventReason,
  samplesFromCandles,
  type PriceSample,
  type TradeLifecycleEvent,
} from "../../src/lib/trade-lifecycle.ts";
import {
  resolveSnapshotLevels,
  resolveStep4SyncAction,
  type TradingViewSnapshot,
} from "../../src/lib/stop-trail.ts";

const BASE = Date.UTC(2026, 11, 10, 14, 30, 0); // 09:30:00 NY (EST)
const MIN = 60_000;

// 1. Idempotent event merging, chronological ordering, and reason preservation
{
  const e1: TradeLifecycleEvent = {
    id: makeLifecycleEventId("entry", BASE, 21000, "MNQ"),
    seq: 1,
    type: "entry",
    at: BASE,
    nyTime: "09:30:00",
    price: 21000,
    qty: 2,
    source: "tradingview",
    direction: "long",
    initialSl: 20990,
    initialTp: 21030,
  };
  const e2: TradeLifecycleEvent = {
    id: makeLifecycleEventId("sl_move", BASE + 2 * MIN, 21000, 1),
    seq: 2,
    type: "sl_move",
    at: BASE + 2 * MIN,
    nyTime: "09:32:00",
    price: 21000,
    oldPrice: 20990,
    distanceMoved: 10,
    gapToMarket: 12,
    marketPrice: 21012,
    msSinceEntry: 2 * MIN,
    msSincePrev: 2 * MIN,
    trailSeq: 1,
    trailCount: 1,
    source: "tradingview",
    reasonKey: "breakeven",
    reasonNote: "Protected entry after impulse",
  };

  // Re-ingest out-of-order + duplicate without reason — should dedupe & preserve reason
  const merged = mergeLifecycleEvents([e2, e1], [{ ...e2, reasonKey: null, reasonNote: null }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].type, "entry");
  assert.equal(merged[0].seq, 1);
  assert.equal(merged[1].type, "sl_move");
  assert.equal(merged[1].seq, 2);
  assert.equal(merged[1].reasonKey, "breakeven");
  assert.equal(merged[1].reasonNote, "Protected entry after impulse");

  const patched = patchLifecycleEventReason(merged, e2.id, "structure", "Moved under HL");
  assert.equal(patched[1].reasonKey, "structure");
  assert.equal(patched[1].reasonNote, "Moved under HL");
}

// 2. Partial taken early while price keeps running (left-on-the-table math)
{
  // MNQ ($2/pt): Long 3 @ 21000, SL 20990 (10pt = $20/ct, $60 total), TP 21030
  // Partial 1: close 1 @ 21010 (+$20, +1R for 1ct) at t+2m
  // Price runs to 21035 during trade, final exit 2 @ 21030 (+$120) at t+10m
  // Post-exit continuation reaches 21045 (+15 pts after exit)
  const events: TradeLifecycleEvent[] = [
    {
      id: makeLifecycleEventId("entry", BASE, 21000),
      seq: 1,
      type: "entry",
      at: BASE,
      nyTime: "09:30:00",
      price: 21000,
      qty: 3,
      source: "tradingview",
      direction: "long",
      initialSl: 20990,
      initialTp: 21030,
    },
    {
      id: makeLifecycleEventId("partial_exit", BASE + 2 * MIN, 21010, 1),
      seq: 2,
      type: "partial_exit",
      at: BASE + 2 * MIN,
      nyTime: "09:32:00",
      price: 21010,
      qty: 1,
      remainingQty: 2,
      realizedPnl: 20,
      rAtTime: 1,
      source: "tradingview",
      reasonKey: "scale-out",
    },
    {
      id: makeLifecycleEventId("final_exit", BASE + 10 * MIN, 21030),
      seq: 3,
      type: "final_exit",
      at: BASE + 10 * MIN,
      nyTime: "09:40:00",
      price: 21030,
      qty: 2,
      remainingQty: 0,
      exitHow: "tp",
      source: "tradingview",
    },
  ];
  const pricePath: PriceSample[] = [
    { t: BASE, h: 21005, l: 20996, c: 21004 },
    { t: BASE + 2 * MIN, h: 21012, l: 21004, c: 21010 },
    { t: BASE + 6 * MIN, h: 21035, l: 21010, c: 21028 },
    { t: BASE + 10 * MIN, h: 21032, l: 21025, c: 21030 },
  ];
  const postExitPath: PriceSample[] = [
    { t: BASE + 15 * MIN, h: 21045, l: 21028, c: 21042 },
  ];

  const m = computeTradeLifecycleMetrics({
    instrument: "MNQ",
    direction: "long",
    entryPrice: 21000,
    exitPrice: 21030,
    quantity: 3,
    events,
    pricePath,
    postExitPath,
    postExitWindowMinutes: 30,
    postExitSource: "live",
  });

  assert.equal(m.initialRiskPoints, 10);
  assert.equal(m.initialRiskDollars, 60);
  assert.equal(m.mfePoints, 35);
  assert.equal(m.mfeDollars, 210);
  assert.equal(m.mfeR, 3.5);
  assert.equal(m.maePoints, 4);
  assert.equal(m.maeDollars, 24);
  assert.equal(m.exitHow, "tp");
  assert.equal(m.partialEvaluations.length, 1);

  const p = m.partialEvaluations[0];
  assert.equal(p.realizedPnl, 20);
  assert.equal(p.bestPriceAfter, 21045);
  assert.equal(p.ifHeldToFinalExit?.pnl, 60);
  assert.equal(p.ifHeldToFinalExit?.netEffectDollars, -40); // cost $40 vs holding to final exit
  assert.equal(p.ifHeldToFinalExit?.netEffectR, -2);
  assert.equal(p.ifHeldToTp?.pnl, 60);
  assert.equal(p.ifStoppedAtSl?.pnl, -20);
  assert.equal(p.ifStoppedAtSl?.netEffectDollars, 40);
  assert.equal(p.leftOnTableDollars, 70); // best 21045 ($90) - actual $20 = $70
  assert.equal(p.leftOnTableR, 3.5);

  assert.equal(m.postExitContinuation?.bestPriceAfterExit, 21045);
  assert.equal(m.postExitContinuation?.continuationPoints, 15);
  assert.equal(m.postExitContinuation?.continuationDollars, 90);
}

// 3. Partial taken before price reverses (net effect positive — partial saved money)
{
  // MNQ Short 2 @ 21000, SL 21010 (10pt = $20/ct)
  // Partial 1 @ 20985 (+$30, +1.5R), then price reverses and stops out remaining 1 @ 21010 (-$20)
  const events: TradeLifecycleEvent[] = [
    {
      id: makeLifecycleEventId("entry", BASE, 21000),
      seq: 1,
      type: "entry",
      at: BASE,
      nyTime: "09:30:00",
      price: 21000,
      qty: 2,
      source: "tradingview",
      direction: "short",
      initialSl: 21010,
      initialTp: 20970,
    },
    {
      id: makeLifecycleEventId("partial_exit", BASE + 3 * MIN, 20985, 1),
      seq: 2,
      type: "partial_exit",
      at: BASE + 3 * MIN,
      nyTime: "09:33:00",
      price: 20985,
      qty: 1,
      remainingQty: 1,
      realizedPnl: 30,
      rAtTime: 1.5,
      source: "tradingview",
      reasonKey: "momentum-fade",
    },
    {
      id: makeLifecycleEventId("final_exit", BASE + 8 * MIN, 21010),
      seq: 3,
      type: "final_exit",
      at: BASE + 8 * MIN,
      nyTime: "09:38:00",
      price: 21010,
      qty: 1,
      remainingQty: 0,
      exitHow: "sl",
      source: "tradingview",
    },
  ];
  const pricePath: PriceSample[] = [
    { t: BASE + 3 * MIN, h: 20995, l: 20985, c: 20990 },
    { t: BASE + 8 * MIN, h: 21012, l: 20992, c: 21010 },
  ];

  const m = computeTradeLifecycleMetrics({
    instrument: "MNQ",
    direction: "short",
    entryPrice: 21000,
    exitPrice: 21010,
    quantity: 2,
    events,
    pricePath,
  });

  const p = m.partialEvaluations[0];
  assert.equal(p.ifHeldToFinalExit?.pnl, -20);
  assert.equal(p.ifHeldToFinalExit?.netEffectDollars, 50); // +$30 vs -$20 = saved $50
  assert.equal(p.ifHeldToFinalExit?.netEffectR, 2.5);
  assert.equal(p.leftOnTableDollars, 0); // never went lower than 20985
  assert.equal(m.totalPartialNetEffectDollars, 50);
}

// 4. TP move, TP cancel, and 30m candle backfill conversion
{
  const events: TradeLifecycleEvent[] = [
    {
      id: makeLifecycleEventId("entry", BASE, 21000),
      seq: 1,
      type: "entry",
      at: BASE,
      nyTime: "09:30:00",
      price: 21000,
      qty: 1,
      source: "tradingview",
      direction: "long",
      initialSl: 20990,
      initialTp: 21020,
    },
    {
      id: makeLifecycleEventId("tp_move", BASE + 2 * MIN, 21040),
      seq: 2,
      type: "tp_move",
      at: BASE + 2 * MIN,
      nyTime: "09:32:00",
      price: 21040,
      oldPrice: 21020,
      distanceMoved: 20,
      source: "tradingview",
    },
    {
      id: makeLifecycleEventId("tp_cancel", BASE + 4 * MIN, 21040),
      seq: 3,
      type: "tp_cancel",
      at: BASE + 4 * MIN,
      nyTime: "09:34:00",
      price: 21040,
      oldPrice: 21040,
      source: "tradingview",
    },
  ];
  const candles = [
    { time: Math.floor((BASE + 5 * MIN) / 1000), open: 21010, high: 21025, low: 21008, close: 21022 },
    { time: Math.floor((BASE + 12 * MIN) / 1000), open: 21022, high: 21050, low: 21020, close: 21046 },
  ];
  const postExit = samplesFromCandles(candles, BASE + 5 * MIN, BASE + 35 * MIN);
  assert.equal(postExit.length, 2);

  const m = computeTradeLifecycleMetrics({
    instrument: "MNQ",
    direction: "long",
    entryPrice: 21000,
    exitPrice: 21015,
    quantity: 1,
    events,
    postExitPath: postExit,
    postExitSource: "candles",
  });
  assert.equal(m.tpMoveCount, 1);
  assert.equal(m.tpCancelCount, 1);
  assert.equal(m.postExitContinuation?.source, "candles");
  assert.equal(m.postExitContinuation?.continuationPoints, 35);
}

// 5. Legacy trades without lifecycle events remain backward compatible
{
  const m = computeTradeLifecycleMetrics({
    instrument: "MNQ",
    direction: "long",
    entryPrice: 21000,
    exitPrice: 21020,
    quantity: 1,
    events: undefined,
    pricePath: undefined,
  });
  assert.equal(m.trailCount, 0);
  assert.equal(m.partialCount, 0);
  assert.equal(m.partialEvaluations.length, 0);
  assert.equal(m.postExitContinuation, null);
  assert.deepEqual(mergePriceSamples(undefined, undefined), []);
}

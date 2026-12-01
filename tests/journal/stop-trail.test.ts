import assert from "node:assert/strict";
import {
  classifyStopMove,
  computePeakCapture,
  favorableMovePts,
  inferExitReason,
  normalizeTvSymbol,
  recordPriceAdjustment,
  resolveSnapshotLevels,
  summarizeStopTrail,
} from "@/lib/stop-trail";

// 1. SL classification: SL1 -> SL2 -> SL3
assert.equal(classifyStopMove("long", 21400, null, 21380), "initial");
assert.equal(classifyStopMove("long", 21400, 21380, 21400), "breakeven");
assert.equal(classifyStopMove("long", 21400, 21380, 21390), "tighten");
assert.equal(classifyStopMove("long", 21400, 21400, 21425), "trail");
assert.equal(classifyStopMove("long", 21400, 21380, 21370), "widen");

assert.equal(classifyStopMove("short", 21400, 21420, 21400), "breakeven");
assert.equal(classifyStopMove("short", 21400, 21400, 21375), "trail");
assert.equal(classifyStopMove("short", 21400, 21420, 21435), "widen");

// 2. Sequential trail recording + deduplication + summary
let list = recordPriceAdjustment([], {
  kind: "sl",
  toPrice: 21380,
  direction: "long",
  entryPrice: 21400,
  source: "tradingview",
});
assert.equal(list.length, 1);
assert.equal(list[0]!.label, "SL1");
assert.equal(list[0]!.move, "initial");

// Duplicate same price is ignored
list = recordPriceAdjustment(list, {
  kind: "sl",
  toPrice: 21380,
  direction: "long",
  entryPrice: 21400,
  source: "tradingview",
});
assert.equal(list.length, 1);

// Move to breakeven (SL2)
list = recordPriceAdjustment(list, {
  kind: "sl",
  toPrice: 21400,
  direction: "long",
  entryPrice: 21400,
  source: "tradingview",
});
assert.equal(list.length, 2);
assert.equal(list[1]!.label, "SL2");
assert.equal(list[1]!.fromPrice, 21380);
assert.equal(list[1]!.move, "breakeven");
assert.equal(favorableMovePts("long", list[1]!.fromPrice, list[1]!.toPrice), 20);

list[1] = { ...list[1]!, reasonKey: "breakeven", note: "Swept local high" };
const summary = summarizeStopTrail(list, "long", 21400);
assert.equal(summary.initialSl, 21380);
assert.equal(summary.finalSl, 21400);
assert.equal(summary.movedCount, 1);
assert.equal(summary.trailedPts, 20);
assert.ok(summary.summaryText?.includes("SL2 (21400): Swept local high"));

// 3. TradingView symbol normalization + Buy Stop / Sell Stop resolution
assert.equal(normalizeTvSymbol("CME_MINI:MNQ1!"), "MNQ");
assert.equal(normalizeTvSymbol("NQ1!"), "NQ");
assert.equal(normalizeTvSymbol("EURUSD"), "EURUSD");

const buyStopSnap = resolveSnapshotLevels({
  instrument: "CME_MINI:MNQ1!",
  buyStop: 21410,
  stopLoss: 21385,
  takeProfit: 21470,
  quantity: 2,
});
assert.equal(buyStopSnap.instrument, "MNQ");
assert.equal(buyStopSnap.direction, "long");
assert.equal(buyStopSnap.entryPrice, 21410);
assert.equal(buyStopSnap.stopLoss, 21385);
assert.equal(buyStopSnap.takeProfit, 21470);
assert.equal(buyStopSnap.pendingStopLabel, "Buy Stop 21410");

const sellStopSnap = resolveSnapshotLevels({
  instrument: "ES1!",
  sellStop: 5980,
  stopLoss: 5990,
  takeProfit: 5955,
});
assert.equal(sellStopSnap.instrument, "ES");
assert.equal(sellStopSnap.direction, "short");
assert.equal(sellStopSnap.entryPrice, 5980);
assert.equal(sellStopSnap.pendingStopLabel, "Sell Stop 5980");

// 4. Peak profit vs close capture
const cap = computePeakCapture(1000, 620);
assert.ok(cap);
assert.equal(cap.gaveBack, 380);
assert.equal(cap.capturePct, 62);
assert.equal(computePeakCapture(0, 100), null);

// 5. Infer exit reason (TP vs Trailed SL vs SL vs Manual)
const infTp = inferExitReason({ exitPrice: 21470, entryPrice: 21400, stopLoss: 21400, takeProfit: 21470, stopAdjustments: list });
assert.equal(infTp?.exitReason, "tp");
const infTrailed = inferExitReason({ exitPrice: 21400, entryPrice: 21400, stopLoss: 21400, takeProfit: 21470, stopAdjustments: list });
assert.equal(infTrailed?.exitReason, "trailed-sl");
assert.equal(infTrailed?.exitLinkedStopId, list[1]!.id);
const infManual = inferExitReason({ exitPrice: 21442, entryPrice: 21400, stopLoss: 21400, takeProfit: 21470, stopAdjustments: list });
assert.equal(infManual?.exitReason, "manual");

// 6. Separate Sell Stop / Buy Stop / Limit orders mapped to SL and TP when in a position
const longWithSeparateOrders = resolveSnapshotLevels({
  instrument: "MNQ",
  direction: "long",
  entryPrice: 27160,
  sellStop: 27140,
  sellLimit: 27220,
});
assert.equal(longWithSeparateOrders.stopLoss, 27140);
assert.equal(longWithSeparateOrders.takeProfit, 27220);

const shortWithSeparateOrders = resolveSnapshotLevels({
  instrument: "MNQ",
  direction: "short",
  entryPrice: 27175,
  buyStop: 27202.5,
  buyLimit: 27123.75,
});
assert.equal(shortWithSeparateOrders.stopLoss, 27202.5);
assert.equal(shortWithSeparateOrders.takeProfit, 27123.75);

console.log("stop-trail tests passed");

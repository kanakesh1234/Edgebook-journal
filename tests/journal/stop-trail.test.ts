import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {
  classifyStopMove,
  computePeakCapture,
  favorableMovePts,
  inferExitReason,
  mergeTvStopHistory,
  normalizeTvSymbol,
  profitLeftReasonOption,
  recordPriceAdjustment,
  resolveSnapshotLevels,
  summarizeStopTrail,
} from "@/lib/stop-trail";
import { formatNyParts, nyHhmm, nyHhmmss } from "@/lib/format";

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

// 7. Stop trail history & profit-left option resolution
const withHistory = resolveSnapshotLevels({
  instrument: "MNQ",
  direction: "short",
  entryPrice: 27155.5,
  pnl: 26,
  stopLoss: 27150,
  takeProfit: 27123.25,
  stopHistory: [
    { kind: "sl", price: 27180, at: 1000 },
    { kind: "sl", price: 27150, at: 2000 },
  ],
});
assert.equal(withHistory.stopHistory.length, 2);
assert.equal(withHistory.stopHistory[0]!.price, 27180);
assert.equal(withHistory.pnl, 26);
assert.equal(profitLeftReasonOption("trailed-tight")?.label, "Trailed SL too tight");

// 8. Regression checks on TradingView extension reader: valid selectors & strict PnL column matching (never Take profit)
const overlaySrc = fs.readFileSync(path.resolve("safari-extension/extension/tradingview-overlay.js"), "utf8");
assert.ok(!overlaySrc.includes(", > div"), "overlay querySelectorAll must never use invalid ', > div' selector");
const cols = [
  "symbol",
  "side",
  "quantity",
  "avg fill price ↓",
  "take profit",
  "stop loss",
  "last price",
  "unrealized pnl",
  "unrealized pnl %",
  "trade value",
];
const pnlExclude = /take\s*profit|stop\s*loss|%/;
const pnlPatterns = [/^unrealized\s*p&?n?l$/, /^realized\s*p&?n?l$/, /^net\s*p&?n?l$/, /^p&?n?l$/, /(?:unrealized|realized|open|net).*(?:p&?n?l|profit)/];
const matchedPnlCol = pnlPatterns.reduce((found, re) => (found >= 0 ? found : cols.findIndex((c) => re.test(c) && !pnlExclude.test(c))), -1);
assert.equal(matchedPnlCol, 7, "must select 'unrealized pnl' (col 7), never 'take profit' (col 4)");

// 9. New York timezone formatting (EST in Dec = UTC-5, independent of host machine timezone)
const sampleUtc = Date.UTC(2026, 11, 1, 14, 30, 45); // 14:30:45 UTC = 09:30:45 EST (New York)
assert.equal(nyHhmm(sampleUtc), "09:30");
assert.equal(nyHhmmss(sampleUtc), "09:30:45");
assert.deepEqual(formatNyParts(sampleUtc), { hh: "09", mm: "30", ss: "45" });
assert.ok(overlaySrc.includes('timeZone: "America/New_York"'), "overlay must format recording/entry/exit times in New York time");

// 10. Repeated TV snapshots with 2+ stopHistory items + intermediate scalar drag values must NEVER duplicate SL steps (SL16..SL22 regression)
let tvTrail = mergeTvStopHistory([], {
  stopHistory: [
    { kind: "sl", price: 27207.25, at: 1000 },
    { kind: "sl", price: 27193.75, at: 2000 },
  ],
  stopLoss: 27193.75,
  prevFieldSl: null,
  direction: "short",
  entryPrice: 27180,
});
assert.equal(tvTrail.length, 2);
assert.equal(tvTrail[0]!.label, "SL1");
assert.equal(tvTrail[1]!.label, "SL2");

// Simulate 5 subsequent PnL/drag ticks while stopHistory stays [27207.25, 27193.75] and live dragged scalar stopLoss moves mid-drag
for (const liveDragSl of [27193.75, 27191.5, 27188.0, 27185.25, 27193.75]) {
  tvTrail = mergeTvStopHistory(tvTrail, {
    stopHistory: [
      { kind: "sl", price: 27207.25, at: 1000 },
      { kind: "sl", price: 27193.75, at: 2000 },
    ],
    stopLoss: liveDragSl,
    prevFieldSl: 27193.75,
    direction: "short",
    entryPrice: 27180,
  });
}
assert.equal(tvTrail.length, 2, "repeated TV snapshots & mid-drag scalar SL must never create SL3..SL22 oscillation");

// When drag finishes & overlay commits settled SL3, only SL3 appends once
tvTrail = mergeTvStopHistory(tvTrail, {
  stopHistory: [
    { kind: "sl", price: 27207.25, at: 1000 },
    { kind: "sl", price: 27193.75, at: 2000 },
    { kind: "sl", price: 27175.0, at: 4000 },
  ],
  stopLoss: 27175.0,
  prevFieldSl: 27193.75,
  direction: "short",
  entryPrice: 27180,
});
assert.equal(tvTrail.length, 3);
assert.equal(tvTrail[2]!.label, "SL3");
assert.equal(tvTrail[2]!.toPrice, 27175.0);

// 11. Overlay popup drag & settle guards regression checks
assert.ok(overlaySrc.includes("snap: false"), "floating popup drag snap must default to false");
assert.ok(overlaySrc.includes("effectiveSl"), "overlay must track buyStop/sellStop as protective SL");
assert.ok(overlaySrc.includes("SL_SETTLE_MS"), "overlay must wait for stop drag to settle before recording SL step");

console.log("stop-trail tests passed");

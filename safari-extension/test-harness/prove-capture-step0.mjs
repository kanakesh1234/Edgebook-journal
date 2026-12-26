import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const EventModel = require("../extension/core/event-model.js");
const TradeBuilder = require("../extension/core/trade-builder.js");
const JournalWriter = require("../extension/core/journal-writer.js");

const { EVENT_TYPES, createEvent } = EventModel;
const builder = TradeBuilder.createTradeBuilder(null, { dragDebounceMs: 500 });

const T0 = Date.parse("2026-06-15T13:35:00.000Z"); // 09:35:00 NY
const sym = "MNQ";
const pv = 2; // $2 per point
const tickSize = 0.25;

// 1. Entry: Long 4 MNQ @ 21000, SL 20980 (-20 pts = $160 risk), TP 21060 (+60 pts = 3R)
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.POSITION_OPENED,
    platform: "vest",
    symbol: sym,
    rawSymbol: "MNQ-PERP",
    side: "long",
    qty: 4,
    price: 21000,
    sl: 20980,
    tp: 21060,
    pointValue: pv,
    tickSize,
    fees: 2.4,
    orderId: "ord-entry-1",
    positionId: "pos-1",
    tsMs: T0,
  })
);

// 2. Price ticks: dips to 20992 (-0.4R MAE), bounces to 21010 (+0.5R)
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 20992, tsMs: T0 + 15_000 }));
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21010, tsMs: T0 + 45_000 }));

// 3. SL Move 1: Tighten below BE (20980 -> 20990) at +60s while price is 21010 (+0.5R)
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.SL_MODIFIED,
    platform: "vest",
    symbol: sym,
    oldPrice: 20980,
    newPrice: 20990,
    marketPrice: 21010,
    brokerAck: true,
    orderId: "ord-sl-1",
    tsMs: T0 + 60_000,
  })
);

// 4. Price rallies to 21020 (+1.0R) -> Partial 1: close 1 contract @ 21020 at +120s
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21020, tsMs: T0 + 115_000 }));
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.PARTIAL_CLOSE,
    platform: "vest",
    symbol: sym,
    qty: 1,
    price: 21020,
    fees: 0.6,
    orderId: "ord-part-1",
    tsMs: T0 + 120_000,
  })
);

// 5. SL Move 2: Move to breakeven (20990 -> 21000.50) at +135s while price is 21022 (+1.1R)
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21022, tsMs: T0 + 130_000 }));
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.SL_MODIFIED,
    platform: "vest",
    symbol: sym,
    oldPrice: 20990,
    newPrice: 21000.5,
    marketPrice: 21022,
    brokerAck: true,
    orderId: "ord-sl-2",
    tsMs: T0 + 135_000,
  })
);

// 6. Price rallies to 21040 (+2.0R) -> Partial 2: close 1 contract @ 21040 at +240s
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21040, tsMs: T0 + 235_000 }));
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.PARTIAL_CLOSE,
    platform: "vest",
    symbol: sym,
    qty: 1,
    price: 21040,
    fees: 0.6,
    orderId: "ord-part-2",
    tsMs: T0 + 240_000,
  })
);

// 7. SL Move 3: Lock profit (21000.50 -> 21025) at +260s while price is 21045 (+2.25R)
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21045, tsMs: T0 + 255_000 }));
builder.processEvent(
  createEvent({
    type: EVENT_TYPES.SL_MODIFIED,
    platform: "vest",
    symbol: sym,
    oldPrice: 21000.5,
    newPrice: 21025,
    marketPrice: 21045,
    brokerAck: true,
    orderId: "ord-sl-3",
    tsMs: T0 + 260_000,
  })
);

// 8. Price pulls back and stops out remaining 2 contracts @ 21025 at +360s
builder.processEvent(createEvent({ type: EVENT_TYPES.PRICE_TICK, platform: "vest", symbol: sym, price: 21032, tsMs: T0 + 310_000 }));
const closeRes = builder.processEvent(
  createEvent({
    type: EVENT_TYPES.POSITION_CLOSED,
    platform: "vest",
    symbol: sym,
    qty: 2,
    price: 21025,
    fees: 1.2,
    orderId: "ord-exit-1",
    tsMs: T0 + 360_000,
  })
);

assert.equal(closeRes.closedTrades.length, 1, "Expected exactly 1 closed trade");
const closedTrade = closeRes.closedTrades[0];
const journalEntry = JournalWriter.toJournalEntry(closedTrade, null);

// Verify every required field arrived intact
assert.equal(journalEntry.initialStopLoss, 20980);
assert.equal(journalEntry.initialTakeProfit, 21060);
assert.equal(journalEntry.captureSource.tickSize, 0.25);
assert.equal(journalEntry.execution.slModifications.length, 3);
assert.equal(journalEntry.execution.partials.length, 2);

const [sl1, sl2, sl3] = journalEntry.execution.slModifications;
assert.equal(sl1.oldPrice, 20980);
assert.equal(sl1.newPrice, 20990);
assert.equal(sl1.sizeLeft, 4);
assert.equal(sl1.rProgressAtMove, 0.5);
assert.equal(sl1.bestRSoFar, 0.5);
assert.equal(sl1.worstRSoFar, -0.4);
assert.equal(sl1.timeSinceEntryMs, 60_000);
assert.equal(sl1.timeSinceLastActionMs, 60_000);

const [p1, p2] = journalEntry.execution.partials;
assert.equal(p1.qty, 1);
assert.equal(p1.sizeBefore, 4);
assert.equal(p1.sizeLeft, 3);
assert.equal(p1.rAtTime, 1);
assert.equal(p1.bestRSoFar, 1);
assert.equal(p1.worstRSoFar, -0.4);
assert.equal(p1.timeSinceEntryMs, 120_000);
assert.equal(p1.timeSinceLastActionMs, 60_000);

assert.equal(sl2.oldPrice, 20990);
assert.equal(sl2.newPrice, 21000.5);
assert.equal(sl2.positionBand, "AT_BREAK_EVEN");
assert.equal(sl2.sizeLeft, 3);
assert.equal(sl2.timeSinceLastActionMs, 15_000);

assert.equal(p2.qty, 1);
assert.equal(p2.sizeBefore, 3);
assert.equal(p2.sizeLeft, 2);
assert.equal(p2.rAtTime, 2);
assert.equal(p2.timeSinceLastActionMs, 105_000);

assert.equal(sl3.oldPrice, 21000.5);
assert.equal(sl3.newPrice, 21025);
assert.equal(sl3.positionBand, "IN_PROFIT");
assert.equal(sl3.sizeLeft, 2);
assert.equal(sl3.bestRSoFar, 2.25);
assert.equal(sl3.timeSinceLastActionMs, 20_000);

assert.ok(journalEntry.execution.pricePath.length >= 8, "Expected full pricePath points");

console.log("STEP 0 CAPTURE PROOF: ALL ASSERTIONS PASSED");
console.log(
  JSON.stringify(
    {
      id: journalEntry.id,
      instrument: journalEntry.instrument,
      direction: journalEntry.direction,
      entryPrice: journalEntry.entryPrice,
      exitPrice: journalEntry.exitPrice,
      initialStopLoss: journalEntry.initialStopLoss,
      initialTakeProfit: journalEntry.initialTakeProfit,
      quantity: journalEntry.quantity,
      fees: journalEntry.fees,
      pnl: journalEntry.pnl,
      rr: journalEntry.rr,
      riskPlan: journalEntry.execution.riskPlan,
      slModifications: journalEntry.execution.slModifications.map((m) => ({
        from: m.fromPrice,
        to: m.toPrice,
        band: m.positionBand,
        rAtMove: m.rProgressAtMove,
        bestR: m.bestRSoFar,
        worstR: m.worstRSoFar,
        sizeLeft: m.sizeLeft,
        tEntryMs: m.timeSinceEntryMs,
        tPrevActionMs: m.timeSinceLastActionMs,
      })),
      partials: journalEntry.execution.partials.map((p) => ({
        n: p.partialNumber,
        price: p.price,
        qty: p.qty,
        sizeBefore: p.sizeBefore,
        sizeLeft: p.sizeLeft,
        rAtTime: p.rAtTime,
        bestR: p.bestRSoFar,
        worstR: p.worstRSoFar,
        tEntryMs: p.timeSinceEntryMs,
        tPrevActionMs: p.timeSinceLastActionMs,
      })),
      pricePathCount: journalEntry.execution.pricePath.length,
    },
    null,
    2
  )
);

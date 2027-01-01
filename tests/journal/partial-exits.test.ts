import assert from "node:assert/strict";
import {
  computeLegPnl,
  computePartialsNetPnl,
  normalizeInstrumentRoot,
  pointValueForSymbol,
} from "../../src/lib/partial-exits";

// 1. Instrument root & pointValue normalization
assert.equal(normalizeInstrumentRoot("MNQ"), "MNQ");
assert.equal(normalizeInstrumentRoot("CME_MINI:MNQ1!"), "MNQ");
assert.equal(normalizeInstrumentRoot("MNQM26"), "MNQ");
assert.equal(normalizeInstrumentRoot("ESU2026"), "ES");
assert.equal(pointValueForSymbol("MNQ"), 2);
assert.equal(pointValueForSymbol("NQ"), 20);
assert.equal(pointValueForSymbol("ES"), 50);
assert.equal(pointValueForSymbol("MES"), 5);

// 2. Single leg P&L
assert.equal(
  computeLegPnl({ direction: "long", entryPrice: 21000, exitPrice: 21020, qty: 1, pointValue: 2 }),
  40,
);
assert.equal(
  computeLegPnl({ direction: "short", entryPrice: 21000, exitPrice: 20975, qty: 2, pointValue: 2 }),
  100,
);
assert.equal(
  computeLegPnl({ direction: "long", entryPrice: 21000, exitPrice: 20990, qty: 1, pointValue: 20 }),
  -200,
);

// 3. Multi-partial + final exit auto P&L math (Long 3 MNQ)
// Entry 21000, Partial 1: 1 @ 21020 (+$40), Partial 2: 1 @ 21040 (+$80), Final: 1 @ 21060 (+$120) -> Total +$240
const longBreakdown = computePartialsNetPnl({
  symbol: "MNQ",
  direction: "long",
  entryPrice: 21000,
  finalExitPrice: 21060,
  totalQty: 3,
  partialExits: [
    { id: "p1", price: 21020, qty: 1, pnl: null, at: 1000, reason: "Scale at 1R" },
    { id: "p2", price: 21040, qty: 1, pnl: null, at: 2000, reason: "Key level" },
  ],
});
assert.deepEqual(longBreakdown.partialPnls, [40, 80]);
assert.equal(longBreakdown.partialPnlSum, 120);
assert.equal(longBreakdown.remainingQty, 1);
assert.equal(longBreakdown.finalExitPnl, 120);
assert.equal(longBreakdown.totalNetPnl, 240);

// 4. Short trade where partials cover all contracts (remainingQty === 0)
const shortAllPartials = computePartialsNetPnl({
  symbol: "MES",
  direction: "short",
  entryPrice: 6000,
  finalExitPrice: 5990,
  totalQty: 2,
  partialExits: [
    { id: "p1", price: 5990, qty: 1, pnl: null, at: 1000 },
    { id: "p2", price: 5980, qty: 1, pnl: null, at: 2000 },
  ],
});
assert.deepEqual(shortAllPartials.partialPnls, [50, 100]);
assert.equal(shortAllPartials.remainingQty, 0);
assert.equal(shortAllPartials.finalExitPnl, null);
assert.equal(shortAllPartials.totalNetPnl, 150);

// 5. Fallback to stored partial.pnl when entryPrice is missing
const brokerSynced = computePartialsNetPnl({
  symbol: "MNQ",
  direction: "long",
  entryPrice: null,
  finalExitPrice: null,
  totalQty: 2,
  partialExits: [{ id: "b1", price: 21050, qty: 1, pnl: 75.5, at: 1000 }],
});
assert.deepEqual(brokerSynced.partialPnls, [75.5]);
assert.equal(brokerSynced.totalNetPnl, 75.5);

console.log("partial-exits tests passed");

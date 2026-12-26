/**
 * Task 1 Unit Tests — Derived Trade Analytics & Future-Capture Fixes.
 * Verifies:
 *  1. First SL is "Initial stop" (NOT a move), even if broker emits SL_MODIFIED.
 *  2. Long & Short SL moves classify accurately into Widened / Tightened / Breakeven / Locked profit.
 *  3. Headline R always uses initial risk; max-risk R is secondary.
 *  4. Missing original SL => null ("unknown") for R and stop widening, never 0.
 *  5. One partial definition everywhere (vs baselineExit = finalExit or initialSl when widened past it)
 *     and Entry + Adds + Partials + Stop widening + Fees === Net P&L.
 *  6. Behaviour cards measure ONLY what the behaviour itself cost (or null => "unknown"), never whole-trade P&L.
 *  7. Raw trade records are never mutated.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const EventModel = require("../extension/core/event-model.js");
const TradeBuilder = require("../extension/core/trade-builder.js");
const TradeAnalytics = require("../extension/core/trade-analytics.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

// 1. Future-capture: First SL arriving as SL_MODIFIED is recorded as Initial stop, NOT a move
test("First SL via SL_MODIFIED is Initial stop, not a move (Long & Short)", () => {
  const tb = TradeBuilder.createTradeBuilder(null, { dragDebounceMs: 100 });
  tb.processEvent({ type: "POSITION_OPENED", platform: "tradingview", symbol: "MNQH2027", side: "short", qty: 1, price: 20000, tsMs: 1000 });
  tb.processEvent({ type: "SL_MODIFIED", platform: "tradingview", symbol: "MNQH2027", newPrice: 20020, tsMs: 2000, brokerAck: true });
  tb.processEvent({ type: "SL_MODIFIED", platform: "tradingview", symbol: "MNQH2027", newPrice: 20035, tsMs: 5000, brokerAck: true });
  const out = tb.processEvent({ type: "POSITION_CLOSED", platform: "tradingview", symbol: "MNQH2027", price: 20035, fees: 2, tsMs: 10000 });
  const closed = out.closedTrades[0];
  assert.equal(closed.riskPlan.initialSl, 20020);
  assert.equal(closed.slModifications.length, 1, "Initial stop must NOT be counted as a move");
  assert.equal(closed.slModifications[0].widened, true);
  assert.equal(closed.slModifications[0].actionLabel, "Widened");
  assert.equal(closed.riskPlan.initialRiskMoney, 40);
  assert.equal(closed.riskPlan.maxRiskMoney, 70);
  assert.equal(closed.result.rMultiple, -1.8); // -72 / 40
  assert.equal(closed.result.rMultipleMaxRisk, -1.03); // -72 / 70
});

// 2. Long & Short SL classification across all 4 move types
test("Long & Short SL move classification (Widened, Tightened, Breakeven, Locked profit)", () => {
  // Long entry 20000, prev SL 19980
  assert.equal(TradeAnalytics.classifySlMoveDirection("long", 20000, 19980, 19970, { tickSize: 0.25 }).label, "Widened");
  assert.equal(TradeAnalytics.classifySlMoveDirection("long", 20000, 19980, 19990, { tickSize: 0.25 }).label, "Tightened");
  assert.equal(TradeAnalytics.classifySlMoveDirection("long", 20000, 19980, 20000.25, { tickSize: 0.25 }).label, "Breakeven");
  assert.equal(TradeAnalytics.classifySlMoveDirection("long", 20000, 19980, 20015, { tickSize: 0.25 }).label, "Locked profit");
  // Short entry 20000, prev SL 20020
  assert.equal(TradeAnalytics.classifySlMoveDirection("short", 20000, 20020, 20030, { tickSize: 0.25 }).label, "Widened");
  assert.equal(TradeAnalytics.classifySlMoveDirection("short", 20000, 20020, 20010, { tickSize: 0.25 }).label, "Tightened");
  assert.equal(TradeAnalytics.classifySlMoveDirection("short", 20000, 20020, 19999.75, { tickSize: 0.25 }).label, "Breakeven");
  assert.equal(TradeAnalytics.classifySlMoveDirection("short", 20000, 20020, 19985, { tickSize: 0.25 }).label, "Locked profit");
});

// 3. Exact additive P&L split + consistent partial definition + non-mutation
test("Short with initial SL + add + widened SL + partial sums to exact Net P&L without mutating raw record", () => {
  const raw = {
    id: "short_complex_1",
    instrument: "MNQH2027",
    direction: "short",
    quantity: 2,
    entryPrice: 20005,
    exitPrice: 20035,
    fees: 4,
    pnl: -44,
    tags: ["HOPE_AND_HOLD", "PROFIT_ANXIETY", "AVERAGING_DOWN_RISK"],
    captureSource: { pointValue: 2, tickSize: 0.25, entryTimeMs: 1000 },
    execution: {
      initialEntryPrice: 20000,
      averageEntry: 20005,
      totalQuantity: 2,
      finalExitPrice: 20035,
      riskPlan: { initialSl: null, finalSl: 20035 },
      entries: [
        { price: 20000, qty: 1, tsMs: 1000, isInitial: true },
        { price: 20010, qty: 1, tsMs: 30000, isInitial: false },
      ],
      slModifications: [
        { oldPrice: null, newPrice: 20020, tsMs: 5000, sizeLeft: 1 },
        { oldPrice: 20020, newPrice: 20035, tsMs: 60000, sizeLeft: 2 },
      ],
      partials: [{ price: 19995, qty: 1, pnl: 20, classification: "FEAR", tsMs: 90000 }],
      scaleIns: [{ price: 20010, qty: 1, inProfitAtAdd: false, tsMs: 30000 }],
    },
  };
  const beforeJson = JSON.stringify(raw);
  const d = TradeAnalytics.analyzeTrade(raw);
  assert.equal(JSON.stringify(raw), beforeJson, "Raw trade must never be mutated");

  assert.equal(d.slMoveCount, 1);
  assert.deepEqual(d.slTimeline.map((x) => x.label), ["Initial stop", "Widened"]);
  assert.equal(d.risk.initialRiskMoney, 40);
  assert.equal(d.risk.maxRiskMoney, 120);
  assert.equal(d.risk.rInitial, -1.1);
  assert.equal(d.risk.rMaxRisk, -0.37);

  // Split: Entry(-40) + Adds(-20) + Partials(+50 vs initialSl=20020) + StopWidening(-30) + Fees(-4) = -44
  assert.equal(d.pnlSplit.entry, -40);
  assert.equal(d.pnlSplit.adds, -20);
  assert.equal(d.pnlSplit.partials, 50);
  assert.equal(d.pnlSplit.stopWidening, -30);
  assert.equal(d.pnlSplit.fees, -4);
  assert.equal(d.pnlSplit.sum, -44);
  assert.equal(d.pnlSplit.exactMatch, true);

  // Behaviour cards use the EXACT same partial definition and behaviour-only costs
  const beh = TradeAnalytics.computeBehaviourSummary([raw]);
  assert.equal(beh.slWidened.cost, -30, "SL Widened card must show -$30, not -$44");
  assert.equal(beh.earlyPartials.cost, 50, "Early Partials card must match split partials (+$50)");
  assert.equal(beh.averagingDown.cost, -20, "Averaging Down card must show add-lot cost (-$20)");
});

// 4. Missing original SL => null ("unknown") for R and stopWidening, never 0
test("Missing original SL produces null ('unknown') for R and stopWidening, never 0", () => {
  const noSlTrade = {
    id: "no_sl_1",
    instrument: "MESH2027",
    direction: "long",
    quantity: 1,
    entryPrice: 6000,
    exitPrice: 5990,
    fees: 1.5,
    pnl: -51.5,
    tags: ["HOPE_AND_HOLD"],
    captureSource: { pointValue: 5, tickSize: 0.25, entryTimeMs: 1000 },
    execution: {
      initialEntryPrice: 6000,
      averageEntry: 6000,
      totalQuantity: 1,
      finalExitPrice: 5990,
      riskPlan: { initialSl: null, finalSl: null },
      slModifications: [],
      partials: [],
      scaleIns: [],
    },
  };
  const d = TradeAnalytics.analyzeTrade(noSlTrade);
  assert.equal(d.hasInitialSl, false);
  assert.equal(d.risk.initialRiskMoney, null);
  assert.equal(d.risk.rInitial, null);
  assert.equal(d.pnlSplit.stopWidening, null, "stopWidening must be null (unknown), never 0");
  assert.equal(d.pnlSplit.entry, -50);
  assert.equal(d.pnlSplit.fees, -1.5);
  assert.equal(d.pnlSplit.sum, -51.5);

  const beh = TradeAnalytics.computeBehaviourSummary([noSlTrade]);
  assert.equal(beh.slWidened.cost, null, "SL Widened card must be null (unknown) when initial SL is missing");
});

console.log(`\nALL ${passed} TASK 1 UNIT TESTS PASSED.`);

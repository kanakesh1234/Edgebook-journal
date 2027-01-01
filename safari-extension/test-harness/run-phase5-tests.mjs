import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const EM = require("../extension/core/event-model.js");
const TradeBuilder = require("../extension/core/trade-builder.js");
const PsychologyEngine = require("../extension/core/psychology-engine.js");
const JournalWriter = require("../extension/core/journal-writer.js");
const TVAdapter = require("../extension/adapters/tradingview-adapter.js");
const VestAdapter = require("../extension/adapters/vestmarkets-adapter.js");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// 1. SL Drag Coalescing: 40 modify frames over 2s -> exactly ONE SL_MODIFIED
test("SL drag burst (40 frames over 2s) coalesces to 1 SL_MODIFIED with metadata", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900000000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "short",
    qty: 2,
    price: 25000,
    sl: 25020,
    tp: 24960,
    tsMs: t0,
  }));

  // Price moves halfway to TP (+20 pts = +1R)
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.PRICE_TICK,
    symbol: "MNQ",
    price: 24980,
    tsMs: t0 + 10000,
  }));

  // Drag SL from 25020 to 25000 in 40 steps over 2000ms (50ms apart)
  for (let i = 1; i <= 40; i++) {
    const px = 25020 - i * 0.5;
    const out = b.processEvent(EM.createEvent({
      platform: "tradingview",
      type: EM.EVENT_TYPES.SL_MODIFIED,
      symbol: "MNQ",
      side: "short",
      orderId: "ord_sl_1",
      newPrice: px,
      marketPrice: 24980,
      tsMs: t0 + 15000 + i * 50,
    }));
    assert.equal(out.dragPending, true, "intermediate step must be pending");
  }

  // While in flight: Adjusting SL... active, zero committed SL rows
  const liveMid = b.getOpenTrades()[0];
  assert.ok(liveMid.adjusting && liveMid.adjusting.kind === "SL", "live card should show adjusting SL");
  assert.equal(liveMid.slModifications.length, 0, "no committed rows while drag is in flight");

  // 1600ms after last step -> flush commits ONE SL_MODIFIED
  const committed = b.flushPendingDrags(t0 + 15000 + 2000 + 1600);
  assert.equal(committed.length, 1, "should commit exactly 1 drag");
  const liveAfter = b.getOpenTrades()[0];
  assert.equal(liveAfter.adjusting, null, "adjusting cleared after commit");
  assert.equal(liveAfter.slModifications.length, 1, "exactly 1 SL_MODIFIED committed");

  const mod = liveAfter.slModifications[0];
  assert.equal(mod.fromPrice, 25020);
  assert.equal(mod.toPrice, 25000);
  assert.equal(mod.rawStepCount, 40);
  assert.equal(mod.dragDuration, 1950);
  assert.equal(mod.positionBand, "AT_BREAK_EVEN");
  assert.equal(mod.progressTowardTpPct, 50);
});

// 2. Drag out and back to start price -> ZERO SL_MODIFIED events
test("SL drag out and back to start price records zero events", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900100000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25000,
    sl: 24980,
    tsMs: t0,
  }));

  const steps = [24982, 24985, 24990, 24985, 24982, 24980];
  steps.forEach((px, idx) => {
    b.processEvent(EM.createEvent({
      platform: "tradingview",
      type: EM.EVENT_TYPES.SL_MODIFIED,
      symbol: "MNQ",
      orderId: "ord_sl_2",
      newPrice: px,
      marketPrice: 25005,
      tsMs: t0 + 5000 + idx * 80,
    }));
  });

  const committed = b.flushPendingDrags(t0 + 5000 + 600 + 1600);
  assert.equal(committed.length, 0, "drag returning to start price must commit 0 events");
  assert.equal(b.getOpenTrades()[0].slModifications.length, 0);
});

// 3. Two deliberate SL moves 3 seconds apart -> TWO SL_MODIFIED events
test("Two deliberate SL moves 3s apart record exactly 2 events with time gap", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900200000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 2,
    price: 25000,
    sl: 24980,
    tp: 25060,
    tsMs: t0,
  }));

  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.SL_MODIFIED,
    symbol: "MNQ",
    orderId: "ord_sl_3",
    newPrice: 25000,
    marketPrice: 25030,
    tsMs: t0 + 20000,
  }));
  b.flushPendingDrags(t0 + 21600);

  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.SL_MODIFIED,
    symbol: "MNQ",
    orderId: "ord_sl_3",
    newPrice: 25020,
    marketPrice: 25045,
    tsMs: t0 + 23000,
  }));
  b.flushPendingDrags(t0 + 24600);

  const mods = b.getOpenTrades()[0].slModifications;
  assert.equal(mods.length, 2);
  assert.equal(mods[0].toPrice, 25000);
  assert.equal(mods[1].toPrice, 25020);
  assert.equal(mods[1].positionBand, "IN_PROFIT");
  assert.equal(mods[1].lockedR, 1);
  assert.equal(mods[1].timeGapSincePrevMs, 3000);
});

// 4. TP drag & pending entry drag coalescing
test("TP drag and pending ENTRY_MODIFIED drag coalesce cleanly", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900300000;
  // Pending entry drag before position opens
  for (let i = 1; i <= 5; i++) {
    b.processEvent(EM.createEvent({
      platform: "tradingview",
      type: EM.EVENT_TYPES.ENTRY_MODIFIED,
      symbol: "MNQ",
      orderId: "entry_1",
      oldPrice: 25000 + (i - 1),
      newPrice: 25000 + i,
      tsMs: t0 + i * 50,
    }));
  }
  const entryCommitted = b.flushPendingDrags(t0 + 2000);
  assert.equal(entryCommitted.length, 1);
  assert.equal(entryCommitted[0].kind, "ENTRY");
  assert.equal(entryCommitted[0].fromPrice, 25000);
  assert.equal(entryCommitted[0].toPrice, 25005);
  assert.equal(entryCommitted[0].rawStepCount, 5);

  // TP drag
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25005,
    sl: 24985,
    tp: 25045,
    tsMs: t0 + 2000,
  }));
  for (let i = 1; i <= 10; i++) {
    b.processEvent(EM.createEvent({
      platform: "tradingview",
      type: EM.EVENT_TYPES.TP_MODIFIED,
      symbol: "MNQ",
      orderId: "tp_1",
      newPrice: 25045 + i,
      marketPrice: 25015,
      tsMs: t0 + 5000 + i * 40,
    }));
  }
  const tpCommitted = b.flushPendingDrags(t0 + 7000);
  assert.equal(tpCommitted.length, 1);
  assert.equal(b.getOpenTrades()[0].tpModifications.length, 1);
  assert.equal(b.getOpenTrades()[0].tpModifications[0].toPrice, 25055);
});

// 5. No-TP huge order-ID bug (3,952,807,287) is blocked by sanitizePrice + TVAdapter
test("No-TP 10-digit order ID (3,952,807,287) is sanitized to null and live.hasTp is false", () => {
  assert.equal(EM.sanitizePrice(3952807287, 25000), null);
  assert.equal(EM.sanitizePrice("3952807287", 25000), null);
  assert.equal(EM.sanitizePrice(25050, 25000), 25050);

  const emitted = [];
  const adapter = TVAdapter.createTradingViewAdapter({ onEmit: (e) => emitted.push(e) });
  const b = TradeBuilder.createTradeBuilder();

  adapter.parseWsMessage(JSON.stringify({
    text: {
      channel: "trading",
      content: {
        _ts: 1765900400000,
        m: "execution_update",
        p: { id: "ex1", order: "ord1", symbol: "CME_MINI:MNQH2027", side: "buy", qty: 1, price: 25000 },
      },
    },
  }), 1765900400000);

  // Bogus 10-digit order ID in tp field on position_update
  adapter.parseWsMessage(JSON.stringify({
    text: {
      channel: "trading",
      content: {
        _ts: 1765900400500,
        m: "position_update",
        p: { symbol: "CME_MINI:MNQH2027", side: "buy", qty: 1, avg_price: 25000, sl: 24980, tp: 3952807287 },
      },
    },
  }), 1765900400500);

  for (const ev of emitted) {
    if (ev.type !== "BROKER_NET_SEEN") b.processEvent(ev);
  }
  const open = b.getOpenTrades()[0];
  assert.ok(open, "trade should be open");
  assert.equal(open.initialTp, null);
  assert.equal(open.live.hasTp, false);
  assert.equal(open.initialSl, 24980);
});

// 6. Deep Trade Analysis: Partials (Fear vs Planned + Runner comparison), Timing, Scale-in, Psychology
test("Deep analysis: partials classification, runner comparison, timing in profit/DD, scale-in", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900500000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 2,
    price: 25000,
    sl: 24980,
    tp: 25060, // 3R target
    tsMs: t0,
  }));

  // Brief drawdown scare (-0.3R)
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 24994, tsMs: t0 + 3000 }));
  // Rebounds to +0.4R -> Fear partial (1 contract at 25008, 9s after entry)
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 25008, tsMs: t0 + 8000 }));
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.PARTIAL_CLOSE,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25008,
    tsMs: t0 + 9000,
  }));

  // Scale-in +1 in profit (+1.0R) -> Conviction
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 25020, tsMs: t0 + 25000 }));
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.SCALE_IN,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25020,
    tsMs: t0 + 26000,
  }));

  // Price runs to +2.0R above new avgEntry (25010 + 40 = 25050) -> Planned partial
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 25050, tsMs: t0 + 50000 }));
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.PARTIAL_CLOSE,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25050,
    tsMs: t0 + 51000,
  }));

  // Runner hits TP at 25060
  const closedOut = b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_CLOSED,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25060,
    reason: EM.EXIT_REASONS.TP,
    tsMs: t0 + 90000,
  }));

  const trade = closedOut.closedTrades[0];
  assert.ok(trade);
  assert.equal(trade.partials.length, 2);
  assert.equal(trade.partials[0].partialNumber, 1);
  assert.equal(trade.partials[0].classification, "FEAR");
  assert.ok(trade.partials[0].runnerComparison && trade.partials[0].runnerComparison.summary.includes("left"), "partial 1 runner left R on table");
  assert.equal(trade.partials[1].partialNumber, 2);
  assert.equal(trade.partials[1].classification, "PLANNED");
  assert.equal(trade.scaleIns[0].classification, "CONVICTION");
  assert.ok(trade.timing.timeInProfitMs > 0);
  assert.ok(trade.timing.timeInDrawdownMs > 0);
  assert.equal(trade.timing.timeFromMfeToExitMs, 0);
});

// 7. Short trade (<15s) psychology guard
test("Trade under 15s returns 'Too short for a reliable behavioral read' with factual items only", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900600000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25000,
    sl: 24980,
    tsMs: t0,
  }));
  const out = b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_CLOSED,
    symbol: "MNQ",
    side: "long",
    qty: 1,
    price: 25005,
    reason: EM.EXIT_REASONS.MANUAL,
    tsMs: t0 + 7000,
  }));
  const psy = PsychologyEngine.analyzeTrade(out.closedTrades[0]);
  assert.equal(psy.tooShort, true);
  assert.equal(psy.verdict, "Too short for a reliable behavioral read");
  assert.ok(Array.isArray(psy.factualItems) && psy.factualItems.length >= 2);
});

// 8. Scenario B discipline score calibration (no more uncapped 9/100 penalty crush)
test("Scenario B style trade (BE at >=50% to TP, scale-in in profit, SL moves) scores fairly", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765900700000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQ",
    side: "long",
    qty: 2,
    price: 25000,
    sl: 24980,
    tp: 25040,
    tsMs: t0,
  }));
  // Move to 55% of TP (+22 pts) -> scale-in +1 in profit + move SL to BE
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 25022, tsMs: t0 + 25000 }));
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.SCALE_IN, symbol: "MNQ", side: "long", qty: 1, price: 25022, tsMs: t0 + 26000 }));
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.SL_MODIFIED, symbol: "MNQ", orderId: "slb", newPrice: 25000, marketPrice: 25022, tsMs: t0 + 28000 }));
  b.flushPendingDrags(t0 + 30000);
  // Trail SL into profit
  b.processEvent(EM.createEvent({ platform: "tradingview", type: EM.EVENT_TYPES.SL_MODIFIED, symbol: "MNQ", orderId: "slb", newPrice: 25012, marketPrice: 25032, tsMs: t0 + 45000 }));
  b.flushPendingDrags(t0 + 47000);
  // Close at trailed SL
  const out = b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_CLOSED,
    symbol: "MNQ",
    side: "long",
    qty: 3,
    price: 25012,
    reason: EM.EXIT_REASONS.SL,
    tsMs: t0 + 70000,
  }));
  const psy = PsychologyEngine.analyzeTrade(out.closedTrades[0]);
  assert.ok(psy.disciplineScore >= 80, `Expected disciplined score >= 80, got ${psy.disciplineScore}`);
  assert.ok(psy.tags.includes("DISCIPLINED_TRAIL"));
  assert.ok(psy.tags.includes("CONFIDENCE_ADD"));
});

// 9. Vest Markets Replay Fixture test
test("Vest Markets sanitized replay fixture produces complete closed JournalEntry", () => {
  const fixturePath = path.resolve("safari-extension/test-harness/fixtures/vestmarkets-replay-frames.json");
  const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  const b = TradeBuilder.createTradeBuilder();
  const closed = [];
  const adapter = VestAdapter.createVestMarketsAdapter({
    onEmit: (ev) => {
      if (ev.type === "BROKER_NET_SEEN") return;
      const out = b.processEvent(ev);
      if (out.closedTrades && out.closedTrades.length) closed.push(...out.closedTrades);
    },
  });

  for (const frame of fixture.frames) {
    adapter.inspectStructuredPayload(frame.payload, frame.transport, frame.url, frame.tsMs);
    b.flushPendingDrags(frame.tsMs + 1000);
  }

  assert.equal(closed.length, 1, "Vest fixture should produce 1 closed ETH-PERP trade");
  const trade = closed[0];
  assert.equal(trade.platform, "vest");
  assert.equal(trade.symbol, "ETH-PERP");
  assert.equal(trade.slModifications.length, 1);
  assert.equal(trade.partials.length, 1);
  assert.equal(trade.partials[0].classification, "PLANNED");
  const psy = PsychologyEngine.analyzeTrade(trade);
  const entry = JournalWriter.toJournalEntry(trade, psy);
  assert.equal(entry.brokerSource, "vest");
  assert.ok(entry.pnl > 160);
});

// 10. Live TradingView TP/SL drag echo regression (orderId: null + orderId: "3952992127" 168ms apart)
test("Live TradingView echo (positions orderId:null + orders orderId:3952992127 168ms apart) commits 1 TP_MODIFIED", () => {
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765901000000;
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.POSITION_OPENED,
    symbol: "MNQH2027",
    side: "long",
    qty: 1,
    price: 27012.25,
    sl: 26992.25,
    tp: 27033.5,
    tsMs: t0,
  }));
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.TP_MODIFIED,
    symbol: "MNQH2027",
    orderId: null,
    oldPrice: 27033.5,
    newPrice: 27044.25,
    marketPrice: 27015.0,
    tsMs: t0 + 12000,
  }));
  b.processEvent(EM.createEvent({
    platform: "tradingview",
    type: EM.EVENT_TYPES.TP_MODIFIED,
    symbol: "MNQH2027",
    orderId: "3952992127",
    oldPrice: 27033.5,
    newPrice: 27044.25,
    marketPrice: 27015.0,
    tsMs: t0 + 12168,
  }));
  const committed = b.flushPendingDrags(t0 + 14000);
  assert.equal(committed.length, 1, "must commit exactly 1 TP_MODIFIED, never 2");
  const open = b.getOpenTrades()[0];
  assert.equal(open.tpModifications.length, 1);
  assert.equal(open.tpModifications[0].fromPrice, 27033.5);
  assert.equal(open.tpModifications[0].toPrice, 27044.25);
});

// 11. Live-observed Vest Markets v3 schema (NVDA-USD-PERP@ticker + /v3/positions/opened + numeric orderType)
test("Vest Markets v3 live-observed schema (@ticker, openPrice/isLong, numeric orderType 2/3, /v3/executions)", () => {
  const b = TradeBuilder.createTradeBuilder();
  const closed = [];
  const adapter = VestAdapter.createVestMarketsAdapter({
    onEmit: (ev) => {
      if (ev.type === "BROKER_NET_SEEN") return;
      const out = b.processEvent(ev);
      if (out.closedTrades && out.closedTrades.length) closed.push(...out.closedTrades);
    },
  });
  const t0 = 1797502145000;
  adapter.inspectStructuredPayload({
    tickers: [{ symbol: "NVDA-USD-PERP", markPrice: "194.20", indexPrice: "194.18", status: "TRADING" }],
  }, "fetch", "/v3/ticker/latest", t0);
  adapter.inspectStructuredPayload({
    positions: [{ symbol: "NVDA-USD-PERP", isLong: true, quantity: "10", openPrice: "194.20", markPrice: "194.20", positionId: "pos_v3_1" }],
  }, "fetch", "/v3/positions/opened", t0 + 500);
  adapter.inspectStructuredPayload({
    orders: [
      { id: "sl_v3_1", symbol: "NVDA-USD-PERP", orderType: 3, triggerPrice: "191.20", status: "OPEN" },
      { id: "tp_v3_1", symbol: "NVDA-USD-PERP", orderType: 2, triggerPrice: "200.20", status: "OPEN" },
    ],
  }, "fetch", "/v3/positions/opened-orders", t0 + 800);
  adapter.inspectStructuredPayload({
    channel: "NVDA-USD-PERP@ticker",
    data: { symbol: "NVDA-USD-PERP", markPrice: "197.50", marginMarkPrice: "197.50", indexPrice: "197.48", status: "TRADING" },
  }, "ws", "ws-vest-v3", t0 + 15000);
  const open = b.getOpenTrades()[0];
  assert.ok(open, "NVDA-USD-PERP trade should be open");
  assert.equal(open.symbol, "NVDA-USD-PERP");
  assert.equal(open.initialSl, 191.2);
  assert.equal(open.initialTp, 200.2);
  assert.equal(open.lastMarketPrice, 197.5);
  adapter.inspectStructuredPayload({
    items: [{ id: "exec_v3_9", orderId: "tp_v3_1", symbol: "NVDA-USD-PERP", side: "SELL", quantity: "10", price: "200.20", fee: "0.20", realizedPnl: "60.00", orderType: 2, time: t0 + 45000 }],
  }, "fetch", "/v3/executions", t0 + 45000);
  assert.equal(closed.length, 1, "v3 execution should close the NVDA-USD-PERP trade");
  assert.equal(closed[0].exitReason, "TP");
});

// 12. Slow SL drag with 1.1s pauses + stale ws_pos revert echo -> 1 SL move (regression for +$49 6-SL-moves check)
test("Slow SL drag (6 steps 1.1s apart) + stale ws_pos revert echo commits exactly 1 SL move", () => {
  const emitted = [];
  const adapter = TVAdapter.createTradingViewAdapter({ onEmit: (e) => emitted.push(e) });
  const b = TradeBuilder.createTradeBuilder();
  const t0 = 1765902000000;

  adapter.applyFill({ symbol: "MNQ", side: "long", qty: 1, price: 25000, sl: 24980, tsMs: t0 }, "ws_exec", {});
  // 6 intermediate drag frames spaced 1.1s apart (exceeded old 700ms debounce!)
  const dragPrices = [24984, 24988, 24992, 24995, 24998, 25000];
  dragPrices.forEach((px, idx) => {
    adapter.applyBracketUpdate(
      "SL",
      { symbol: "MNQ", price: px, orderId: "sl_slow_1", explicitModify: true, tsMs: t0 + 10000 + idx * 1100 },
      "ws_order",
      {}
    );
  });
  // Stale ws_pos echo arrives 900ms after final step with an older price (24998)
  adapter.applyBracketUpdate(
    "SL",
    { symbol: "MNQ", price: 24998, tsMs: t0 + 10000 + 5 * 1100 + 900 },
    "ws_pos",
    {}
  );
  for (const ev of emitted) {
    if (ev.type !== "BROKER_NET_SEEN") b.processEvent(ev);
  }
  b.flushPendingDrags(t0 + 10000 + 5 * 1100 + 2500);
  const open = b.getOpenTrades()[0];
  assert.equal(open.slModifications.length, 1, "slow drag + stale echo must commit exactly 1 SL move, not 6");
  assert.equal(open.slModifications[0].fromPrice, 24980);
  assert.equal(open.slModifications[0].toPrice, 25000);
  assert.equal(open.slModifications[0].rawStepCount, 6);
});

console.log(`\nAll Phase 4/5 unit & replay tests passed: ${passed}/12`);

import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { migrateJournalEntries, CURRENT_JOURNAL_SCHEMA_VERSION } from "../../src/lib/journal-migration.ts";
import type { JournalEntry } from "../../src/lib/types.ts";

const require = createRequire(import.meta.url);
const EventModel = require("../../safari-extension/extension/core/event-model.js");
const TradeBuilder = require("../../safari-extension/extension/core/trade-builder.js");
const PsychologyEngine = require("../../safari-extension/extension/core/psychology-engine.js");
const JournalWriter = require("../../safari-extension/extension/core/journal-writer.js");

const { EVENT_TYPES, EXIT_REASONS, createEvent } = EventModel;
const { TAGS, analyzeTrade } = PsychologyEngine;

// ─── 1. ZERO ON-SCREEN UI VERIFICATION ───────────────────────────────────────
{
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve("safari-extension/extension/manifest.json"), "utf8"),
  );
  for (const cs of manifest.content_scripts || []) {
    assert.equal(cs.css, undefined, "No CSS may be injected into trading pages");
  }
  assert.equal(manifest.action?.default_popup, "popup.html", "Action toolbar popup must show compact live P&L popup");

  for (const rel of [
    "safari-extension/extension/adapters/tradingview-adapter.js",
    "safari-extension/extension/adapters/vestmarkets-adapter.js",
    "safari-extension/extension/content-relay.js",
    "safari-extension/extension/edgebook-sync.js",
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(/document\.createElement/.test(src), false, `${rel} must never create DOM elements`);
    assert.equal(/\.appendChild\(/.test(src), false, `${rel} must never inject DOM nodes`);
    assert.equal(/\.innerHTML\s*=/.test(src), false, `${rel} must never mutate innerHTML`);
  }
}

// ─── 2. TRADE BUILDER: SCALE-INS, PARTIALS, P&L MATH, TIMING, MFE/MAE ───────
{
  const builder = TradeBuilder.createTradeBuilder();
  const t0 = 1_760_000_000_000;

  // Open Long 2 MNQ @ 20000, SL 19980 (20 pts = $80 initial risk), TP 20060 (60 pts = 3R)
  builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.POSITION_OPENED,
      symbol: "MNQ",
      side: "long",
      qty: 2,
      price: 20000,
      sl: 19980,
      tp: 20060,
      marketPrice: 20000,
      tsMs: t0,
    }),
  );

  // Adverse tick to 19990 (MAE = 10 pts)
  builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.PRICE_TICK,
      symbol: "MNQ",
      price: 19990,
      tsMs: t0 + 30_000,
    }),
  );

  // Favorable tick to 20035 (+35 pts = 58.33% toward TP)
  builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.PRICE_TICK,
      symbol: "MNQ",
      price: 20035,
      tsMs: t0 + 120_000,
    }),
  );

  // Move SL to break-even (20000) at 58.33% toward TP -> DISCIPLINED_TRAIL
  builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.SL_MODIFIED,
      symbol: "MNQ",
      oldPrice: 19980,
      newPrice: 20000,
      marketPrice: 20035,
      tsMs: t0 + 150_000,
    }),
  );

  // Scale-in +2 MNQ @ 20020 while in profit and SL at BE -> weighted avg = (2*20000 + 2*20020)/4 = 20010
  builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.SCALE_IN,
      symbol: "MNQ",
      side: "long",
      qty: 2,
      price: 20020,
      marketPrice: 20020,
      tsMs: t0 + 180_000,
    }),
  );

  const openAfterAdd = builder.getOpenTrade("tradingview", "MNQ");
  assert.ok(openAfterAdd, "trade must remain open after scale-in");
  assert.equal(openAfterAdd.totalQuantity, 4);
  assert.equal(openAfterAdd.averageEntry, 20010);
  assert.equal(openAfterAdd.addedToPosition, true);
  assert.equal(openAfterAdd.addedToPositionLabel, "added to position");

  // Partial close 1 MNQ @ 20040 at key level -> partial P&L = (20040 - 20010) * 1 * $2 = $60
  const partialRes = builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.PARTIAL_CLOSE,
      symbol: "MNQ",
      side: "long",
      qty: 1,
      price: 20040,
      atKeyLevel: true,
      tsMs: t0 + 240_000,
    }),
  );
  assert.equal(partialRes.closedTrades.length, 0, "partial close must NOT end the trade");

  // Duplicate event check (exact same eventId)
  const dupEv = createEvent({
    eventId: "dup-sl-1",
    platform: "tradingview",
    type: EVENT_TYPES.SL_MODIFIED,
    symbol: "MNQ",
    oldPrice: 20000,
    newPrice: 20025,
    marketPrice: 20045,
    tsMs: t0 + 270_000,
  });
  builder.processEvent(dupEv);
  const dupRes = builder.processEvent(dupEv);
  assert.equal(dupRes.deduped, true, "duplicate eventId must be deduped");

  // Final close remaining 3 MNQ @ 20060 (TP) -> remainder P&L = (20060 - 20010) * 3 * $2 = $300
  const closeRes = builder.processEvent(
    createEvent({
      platform: "tradingview",
      type: EVENT_TYPES.POSITION_CLOSED,
      symbol: "MNQ",
      side: "long",
      qty: 3,
      price: 20060,
      reason: EXIT_REASONS.TP,
      fees: 4,
      tsMs: t0 + 360_000,
    }),
  );

  assert.equal(closeRes.closedTrades.length, 1);
  const trade = closeRes.closedTrades[0];
  assert.equal(trade.averageEntry, 20010);
  assert.equal(trade.totalQuantity, 4);
  assert.equal(trade.partials.length, 1);
  assert.equal(trade.partialsPnlTotal, 60, "partial P&L must be computed separately");
  assert.equal(trade.remainderPnl, 300, "remainder P&L must be computed separately");
  assert.equal(trade.result.grossPnl, 360, "combined gross P&L = partial ($60) + remainder ($300)");
  assert.equal(trade.result.netPnl, 356, "net P&L subtracts fees ($4)");
  assert.equal(trade.riskPlan.initialRiskPoints, 20);
  assert.equal(trade.riskPlan.initialRiskMoney, 80);
  assert.equal(trade.riskPlan.plannedRR, 3);
  assert.equal(trade.result.rMultiple, 4.45, "R multiple = 356 / 80 = 4.45R");
  assert.equal(trade.timing.timeInTradeMs, 360_000);
  assert.equal(trade.timing.timeToFirstSlMoveMs, 150_000);
  assert.equal(trade.timing.timeToFirstPartialMs, 240_000);
  assert.equal(trade.slModifications.length, 2);
  assert.equal(trade.slModifications[0].positionRelativeToEntry, "breakeven");
  assert.equal(trade.slModifications[1].positionRelativeToEntry, "profit_locked");
  assert.ok(trade.result.mfe.points >= 50);
  assert.equal(trade.result.mae.points, 10);

  const psy = analyzeTrade(trade);
  assert.ok(psy.tags.includes(TAGS.DISCIPLINED_TRAIL));
  assert.ok(psy.tags.includes(TAGS.GOOD_PARTIAL));
  assert.ok(psy.tags.includes(TAGS.CONFIDENCE_ADD));
  assert.ok(psy.tags.includes(TAGS.PLAN_FOLLOWED));
  assert.ok(psy.disciplineScore >= 90);
  assert.ok(psy.narrative.length > 40);
}

// ─── 3. REVERSALS, MULTI-POSITION & RELOAD RECOVERY ──────────────────────────
{
  const b1 = TradeBuilder.createTradeBuilder();
  const t0 = 1_760_001_000_000;

  // Open two simultaneous positions: TV MNQ long 1 & Vest BTC-PERP short 2
  b1.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 1, price: 20100, tsMs: t0 }));
  b1.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.POSITION_OPENED, symbol: "BTC-PERP", side: "short", qty: 2, price: 90000, sl: 90500, tp: 88500, tsMs: t0 + 1000 }));
  assert.equal(b1.getOpenTrades().length, 2, "must track multiple simultaneous positions");

  // Simulate page reload / service worker restart via exportState -> importState
  const persisted = JSON.parse(JSON.stringify(b1.exportState()));
  const b2 = TradeBuilder.createTradeBuilder(persisted);
  assert.equal(b2.getOpenTrades().length, 2, "must restore all open trades after reload");

  // Reversal on MNQ: sell 3 @ 20120 -> closes long 1 (+$40) AND opens short 2 @ 20120
  const rev = b2.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.ORDER_OPENED, symbol: "MNQ", side: "short", qty: 3, price: 20120, tsMs: t0 + 60_000 }));
  assert.equal(rev.closedTrades.length, 1, "reversal must emit closed Trade 1");
  assert.equal(rev.closedTrades[0].side, "long");
  assert.equal(rev.closedTrades[0].result.grossPnl, 40);
  const newShort = b2.getOpenTrade("tradingview", "MNQ");
  assert.ok(newShort && newShort.side === "short" && newShort.remainingQuantity === 2, "reversal must open opposite Trade 2 with excess qty");

  // Vest position untouched
  const vestOpen = b2.getOpenTrade("vest", "BTC-PERP");
  assert.ok(vestOpen && vestOpen.remainingQuantity === 2);
}

// ─── 4. PSYCHOLOGY ENGINE: ALL RULES & EDGE CASES ────────────────────────────
{
  const t0 = 1_760_002_000_000;

  // 4a. Premature BE (< 50% toward TP) -> FEAR_OF_LOSS + PREMATURE_BE + exact reason
  const b = TradeBuilder.createTradeBuilder();
  b.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "ES", side: "long", qty: 1, price: 6000, sl: 5990, tp: 6030, tsMs: t0 }));
  b.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.SL_MODIFIED, symbol: "ES", oldPrice: 5990, newPrice: 6000, marketPrice: 6006, tsMs: t0 + 90_000 })); // 20% toward TP
  const c1 = b.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "ES", side: "long", qty: 1, price: 6000, reason: EXIT_REASONS.SL, tsMs: t0 + 180_000 })).closedTrades[0];
  const p1 = analyzeTrade(c1);
  assert.ok(p1.tags.includes(TAGS.FEAR_OF_LOSS));
  assert.ok(p1.tags.includes(TAGS.PREMATURE_BE));
  assert.ok(p1.reasons.includes("SL was tightened before price proved the move because of reluctance to take the loss."));

  // Configurable threshold check: lowering disciplinedTrailMinTpPct to 15 flips it to DISCIPLINED_TRAIL
  const p1Custom = analyzeTrade(c1, { disciplinedTrailMinTpPct: 15 });
  assert.ok(p1Custom.tags.includes(TAGS.DISCIPLINED_TRAIL));

  // 4b. Early SL tighten (not to BE) + stopped out on tight wick -> LOSS_AVERSION + chokedTrade
  const b2 = TradeBuilder.createTradeBuilder();
  b2.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "ES", side: "long", qty: 1, price: 6000, sl: 5980, tp: 6040, tsMs: t0 }));
  b2.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.SL_MODIFIED, symbol: "ES", oldPrice: 5980, newPrice: 5995, marketPrice: 6004, tsMs: t0 + 45_000 })); // 10% toward TP, risk tightened from 20 to 5 pts
  const c2 = b2.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "ES", side: "long", qty: 1, price: 5995, reason: EXIT_REASONS.SL, tsMs: t0 + 90_000 })).closedTrades[0];
  const p2 = analyzeTrade(c2);
  assert.ok(p2.tags.includes(TAGS.LOSS_AVERSION));
  assert.equal(p2.chokedTrade, true, "must flag choked the trade");

  // 4c. SL widened + averaging down + early partial (profit anxiety) + manual exit
  const b3 = TradeBuilder.createTradeBuilder();
  b3.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.POSITION_OPENED, symbol: "ETH-PERP", side: "long", qty: 2, price: 3000, sl: 2950, tp: 3150, tsMs: t0 }));
  b3.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.SCALE_IN, symbol: "ETH-PERP", side: "long", qty: 2, price: 2970, marketPrice: 2970, tsMs: t0 + 60_000 })); // in drawdown
  b3.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.SL_MODIFIED, symbol: "ETH-PERP", oldPrice: 2950, newPrice: 2900, marketPrice: 2960, tsMs: t0 + 120_000 })); // widened!
  b3.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.PARTIAL_CLOSE, symbol: "ETH-PERP", side: "long", qty: 1, price: 3005, tsMs: t0 + 180_000 })); // tiny profit, no level
  const c3 = b3.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.POSITION_CLOSED, symbol: "ETH-PERP", side: "long", qty: 3, price: 2960, reason: EXIT_REASONS.MANUAL, tsMs: t0 + 240_000 })).closedTrades[0];
  const p3 = analyzeTrade(c3);
  assert.ok(p3.tags.includes(TAGS.AVERAGING_DOWN_RISK));
  assert.ok(p3.tags.includes(TAGS.HOPE_AND_HOLD));
  assert.ok(p3.tags.includes(TAGS.BROKEN_RULE));
  assert.ok(p3.tags.includes(TAGS.PROFIT_ANXIETY));
  assert.ok(p3.tags.includes(TAGS.EMOTIONAL_EXIT));
  assert.ok(p3.disciplineScore < 40);

  // 4d. Clean SL hit as planned -> RISK_ACCEPTED
  const b4 = TradeBuilder.createTradeBuilder();
  b4.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.POSITION_OPENED, symbol: "SOL-PERP", side: "short", qty: 10, price: 200, sl: 205, tp: 185, tsMs: t0 }));
  const c4 = b4.processEvent(createEvent({ platform: "vest", type: EVENT_TYPES.POSITION_CLOSED, symbol: "SOL-PERP", side: "short", qty: 10, price: 205, reason: EXIT_REASONS.SL, tsMs: t0 + 300_000 })).closedTrades[0];
  const p4 = analyzeTrade(c4);
  assert.ok(p4.tags.includes(TAGS.RISK_ACCEPTED));
  assert.ok(p4.disciplineScore >= 80);
}

// ─── 5. REPLAY PIPELINE + JOURNAL WRITER + RETRY RESILIENCE ──────────────────
{
  const mem = new Map<string, unknown>();
  const mockStorage = {
    async get(keys: string[]) {
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = mem.get(k);
      return out;
    },
    async set(obj: Record<string, unknown>) {
      for (const [k, v] of Object.entries(obj)) mem.set(k, v);
    },
  };

  let failDrive = true;
  let remotePayload: { entries: JournalEntry[] } = { entries: [] };
  const mockFetch = async (_url: string, init?: { method?: string; body?: string }) => {
    if (failDrive) return { ok: false, status: 503, json: async () => ({}) };
    if (init?.method === "PUT" && init.body) {
      remotePayload = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    return { ok: true, status: 200, json: async () => ({ payload: remotePayload }) };
  };

  mem.set(JournalWriter.STORAGE_KEY_AUTH_TOKEN, "mock-sealed-token");
  const writer = JournalWriter.createJournalWriter({ storage: mockStorage, fetch: mockFetch });

  const builder = TradeBuilder.createTradeBuilder();
  const t0 = 1_760_005_000_000;
  const replayEvents = [
    { platform: "vest", type: EVENT_TYPES.POSITION_OPENED, symbol: "BTC-PERP", side: "long", qty: 1, price: 95000, sl: 94500, tp: 96500, tsMs: t0 },
    { platform: "vest", type: EVENT_TYPES.SCALE_IN, symbol: "BTC-PERP", side: "long", qty: 1, price: 95200, marketPrice: 95200, tsMs: t0 + 60_000 },
    { platform: "vest", type: EVENT_TYPES.SL_MODIFIED, symbol: "BTC-PERP", oldPrice: 94500, newPrice: 95100, marketPrice: 95900, tsMs: t0 + 180_000 },
    { platform: "vest", type: EVENT_TYPES.PARTIAL_CLOSE, symbol: "BTC-PERP", side: "long", qty: 1, price: 96000, plannedLevel: true, tsMs: t0 + 240_000 },
    { platform: "vest", type: EVENT_TYPES.POSITION_CLOSED, symbol: "BTC-PERP", side: "long", qty: 1, price: 96500, reason: EXIT_REASONS.TP, tsMs: t0 + 360_000 },
  ];

  let closedTrade = null;
  for (const raw of replayEvents) {
    const res = builder.processEvent(createEvent(raw));
    if (res.closedTrades.length) closedTrade = res.closedTrades[0];
  }
  assert.ok(closedTrade, "replay sequence must produce a closed trade");
  const psy = analyzeTrade(closedTrade);
  const saved = await writer.saveEntry(closedTrade, psy);

  // Even when Drive failed (503), trade is saved locally and queued safely
  assert.equal((await writer.loadTrades()).length, 1);
  assert.equal((await writer.loadQueue()).length, 1);

  // When Drive recovers, syncPending flushes cleanly with zero loss and zero duplicates
  failDrive = false;
  const syncRes = await writer.syncPending();
  assert.equal(syncRes.synced, 1);
  assert.equal((await writer.loadQueue()).length, 0);
  assert.equal(remotePayload.entries.length, 1);
  assert.equal(remotePayload.entries[0].id, saved.id);
  assert.equal(remotePayload.entries[0].psychology?.disciplineScore, psy.disciplineScore);

  // Replay 5b: Close at SL (full pipeline -> JournalWriter)
  const slBuilder = TradeBuilder.createTradeBuilder();
  const tSl = t0 + 1_000_000;
  const slSeq = [
    { platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MES", side: "long", qty: 2, price: 6930, sl: 6920, tp: 6960, tsMs: tSl },
    { platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "MES", side: "long", qty: 2, price: 6920, reason: EXIT_REASONS.SL, fees: 2.5, tsMs: tSl + 180_000 },
  ];
  let slClosed = null;
  for (const raw of slSeq) {
    const r = slBuilder.processEvent(createEvent(raw));
    if (r.closedTrades.length) slClosed = r.closedTrades[0];
  }
  assert.ok(slClosed, "SL replay must produce a closed trade");
  const slPsy = analyzeTrade(slClosed);
  const slSaved = await writer.saveEntry(slClosed, slPsy);
  assert.equal(slSaved.exitReason, "sl");
  assert.equal(slSaved.pnl, -102.5);
  assert.ok(slSaved.psychology?.tags.includes(TAGS.RISK_ACCEPTED));

  // Replay 5c: Manual exit before SL/TP (full pipeline -> JournalWriter)
  const manBuilder = TradeBuilder.createTradeBuilder();
  const tMan = t0 + 2_000_000;
  const manSeq = [
    { platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MES", side: "short", qty: 2, price: 6950, sl: 6960, tp: 6920, tsMs: tMan },
    { platform: "tradingview", type: EVENT_TYPES.PARTIAL_CLOSE, symbol: "MES", side: "short", qty: 1, price: 6945, tsMs: tMan + 60_000 },
    { platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "MES", side: "short", qty: 1, price: 6944, reason: EXIT_REASONS.MANUAL, fees: 2, tsMs: tMan + 120_000 },
  ];
  let manClosed = null;
  for (const raw of manSeq) {
    const r = manBuilder.processEvent(createEvent(raw));
    if (r.closedTrades.length) manClosed = r.closedTrades[0];
  }
  assert.ok(manClosed, "Manual replay must produce a closed trade");
  const manPsy = analyzeTrade(manClosed);
  const manSaved = await writer.saveEntry(manClosed, manPsy);
  assert.equal(manSaved.exitReason, "manual");
  assert.equal(manSaved.execution?.partialsPnlTotal, 25);
  assert.equal(manSaved.execution?.remainderPnl, 30);
  assert.equal(manSaved.pnl, 53);
  assert.ok(manSaved.psychology?.tags.includes(TAGS.EMOTIONAL_EXIT));
  assert.equal((await writer.loadTrades()).length, 3, "all 3 replay trades (TP, SL, Manual) saved");
}

// ─── 6. RAW -> NORMALIZED EVENT TRACE RING BUFFER (LAST 200 EVENTS) ──────────
{
  const DebugLog = require("../../safari-extension/extension/core/debug-log.js");
  DebugLog.clearEventTrace();
  for (let i = 0; i < 230; i++) {
    DebugLog.recordEventMapping({
      platform: i % 2 === 0 ? "tradingview" : "vest",
      source: "dom",
      raw: { idx: i, symbol: "MES" },
      normalized: { type: EVENT_TYPES.PRICE_TICK, symbol: "MES", price: 6900 + i },
      outcome: "accepted",
    });
  }
  const dumped = DebugLog.getEventTrace(200);
  assert.equal(dumped.length, 200, "ring buffer must cap at last 200 events");
  assert.equal(dumped[0].raw.idx, 30, "oldest retained event must be index 30");
  assert.equal(dumped[199].raw.idx, 229, "newest retained event must be index 229");
}

// ─── 7. SCHEMA MIGRATION (v1/v2 -> v3) ───────────────────────────────────────
{
  const legacyV1 = {
    id: "legacy-1",
    date: "2025-10-12",
    pnl: 250,
    rr: 2.5,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    notes: "Old v1 entry",
    images: [],
    createdAt: 1760000000000,
    updatedAt: 1760000000000,
  } as JournalEntry;

  const migrated = migrateJournalEntries([legacyV1]);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].schemaVersion, CURRENT_JOURNAL_SCHEMA_VERSION);
  assert.equal(migrated[0].pnl, 250);
  assert.equal(migrated[0].instrument, "MNQ");
  assert.deepEqual(migrated[0].images, []);
}

// ─── 8. REAL TRADINGVIEW ADAPTER REPLAY FIXTURES (GROUND TRUTH + A/B/C) ──────
{
  const TvAdapter = require("../../safari-extension/extension/adapters/tradingview-adapter.js");

  function createTvPipeline() {
    const builder = TradeBuilder.createTradeBuilder();
    const emitted: any[] = [];
    const closed: any[] = [];
    const adapter = TvAdapter.createTradingViewAdapter({
      getActiveSymbol: () => "CME_MINI:MNQZ2026",
      onEmit: (ev: any) => {
        emitted.push(ev);
        const res = builder.processEvent(ev);
        if (res.closedTrades && res.closedTrades.length) {
          closed.push(...res.closedTrades);
        }
      },
    });
    return { adapter, builder, emitted, closed };
  }

  // 8a. Ground-truth screenshot bug: CME_MINI:MNQZ2026 LONG 20 @ 26,513.25, TP 26,563.75 (+$2,020),
  //     SL modified via symbol-less toast "Stop Loss order modified ... Sell 20 at 26,499.25" (-$560).
  {
    const { adapter, builder } = createTvPipeline();
    const t0 = 1_760_010_000_000;

    adapter.parseToastText("Order filled: Buy 20 CME_MINI:MNQZ2026 at 26,513.25", t0);
    adapter.parseToastText("Take Profit order placed: Sell 20 at 26,563.75", t0 + 1_000);
    adapter.parseToastText("Stop Loss order modified ... Sell 20 at 26,499.25", t0 + 15_000);

    const openTrades = builder.getOpenTrades();
    assert.equal(openTrades.length, 1, "Active Open Positions must be 1 while trade is open");
    const pos = openTrades[0];
    assert.equal(pos.symbol, "MNQZ2026");
    assert.equal(pos.side, "long");
    assert.equal(pos.remainingQuantity, 20);
    assert.equal(pos.averageEntry, 26513.25);
    assert.equal(pos.currentTp, 26563.75);
    assert.equal(pos.currentSl, 26499.25);
    assert.equal(pos.slModifications.length, 1, "SL modification toast must be logged on active open position");
    assert.equal(pos.slModifications[0].newPrice, 26499.25);
    assert.equal(pos.initialRiskMoney, 560, "20 MNQ * 14 pts * $2 = $560 risk");

    // Collapsed-panel / partial snapshot safety: allowEmptyClose=false must NOT close the trade
    adapter.reconcilePositions([], t0 + 20_000, "dom", false);
    assert.equal(builder.getOpenTrades().length, 1, "Collapsed panel must never falsely close open trade");
  }

  // 8b. Scenario A (Collapsed panel: Toast + WS qsd price ticks -> SL to BE >= 50% to TP -> Close at TP)
  {
    const { adapter, closed } = createTvPipeline();
    const t0 = 1_760_020_000_000;

    adapter.parseToastText("Order filled: Buy 2 CME_MINI:MNQZ2026 at 26,500.00", t0);
    adapter.parseToastText("Stop Loss order placed: Sell 2 at 26,480.00", t0 + 1_000);
    adapter.parseToastText("Take Profit order placed: Sell 2 at 26,560.00", t0 + 2_000);

    const wsPayload = JSON.stringify({ m: "qsd", p: ["qs_1", { n: "CME_MINI:MNQZ2026", v: { lp: 26536 } }] });
    adapter.parseWsMessage(`~m~${wsPayload.length}~m~${wsPayload}`, t0 + 40_000);

    adapter.parseToastText("Stop Loss order modified: Sell 2 at 26,500.00", t0 + 45_000);
    adapter.parseToastText("Take Profit order executed: Sell 2 CME_MINI:MNQZ2026 at 26,560.00", t0 + 120_000);

    assert.equal(closed.length, 1, "Scenario A must finalize into 1 journaled trade");
    const tr = closed[0];
    assert.equal(tr.symbol, "MNQZ2026");
    assert.equal(tr.exitReason, "TP");
    assert.equal(tr.slModifications.length, 1);
    assert.equal(tr.slModifications[0].positionRelativeToEntry, "breakeven");
    assert.equal(tr.slModifications[0].progressTowardTpPct, 60);
    assert.equal(tr.result.grossPnl, 240);
    const psy = analyzeTrade(tr);
    assert.ok(psy.tags.includes(TAGS.DISCIPLINED_TRAIL), "Scenario A must tag DISCIPLINED_TRAIL");
    assert.ok(psy.tags.includes(TAGS.PLAN_FOLLOWED), "Scenario A must tag PLAN_FOLLOWED");
  }

  // 8c. Scenario B (Scale-in + Partial + Close remainder at SL via REST/Toast mix on MESZ2026)
  {
    const { adapter, closed } = createTvPipeline();
    const t0 = 1_760_030_000_000;

    adapter.parseToastText("Order filled: Buy 1 CME_MINI:MESZ2026 at 6,930.00", t0);
    adapter.inspectStructuredPayload(
      { orders: [{ symbol: "CME_MINI:MESZ2026", side: "sell", type: "stop", qty: 1, stopPrice: 6920, status: "working" }] },
      "fetch_res",
      "/trading/account/1/orders"
    );
    adapter.parseToastText("Take Profit order placed: Sell 1 CME_MINI:MESZ2026 at 6,960.00", t0 + 2_000);
    adapter.parseToastText("Order filled: Buy 1 CME_MINI:MESZ2026 at 6,940.00", t0 + 30_000);
    adapter.parseToastText("Order filled: Sell 1 CME_MINI:MESZ2026 at 6,950.00", t0 + 60_000);
    adapter.parseToastText("Stop Loss order executed: Sell 1 CME_MINI:MESZ2026 at 6,920.00", t0 + 120_000);

    assert.equal(closed.length, 1, "Scenario B must merge scale-in and partial into 1 trade");
    const tr = closed[0];
    assert.equal(tr.symbol, "MESZ2026");
    assert.equal(tr.addedToPosition, true);
    assert.equal(tr.totalQuantity, 2);
    assert.equal(tr.averageEntry, 6935);
    assert.equal(tr.partials.length, 1);
    assert.equal(tr.partialsPnlTotal, 75);
    assert.equal(tr.remainderPnl, -75);
    assert.equal(tr.exitReason, "SL");
  }

  // 8d. Scenario C (Short MNQZ2026, early SL move < 50% to TP, manual close -> fear/emotional tags)
  {
    const { adapter, closed } = createTvPipeline();
    const t0 = 1_760_040_000_000;

    adapter.parseToastText("Order filled: Sell 2 CME_MINI:MNQZ2026 at 26,600.00", t0);
    adapter.parseToastText("Stop Loss order placed: Buy 2 at 26,620.00", t0 + 1_000);
    adapter.parseToastText("Take Profit order placed: Buy 2 at 26,540.00", t0 + 2_000);

    const wsPayload = JSON.stringify({ m: "qsd", p: ["qs_1", { n: "CME_MINI:MNQZ2026", v: { lp: 26585 } }] });
    adapter.parseWsMessage(`~m~${wsPayload.length}~m~${wsPayload}`, t0 + 20_000);

    adapter.parseToastText("Stop Loss order modified: Buy 2 at 26,600.00", t0 + 25_000);
    adapter.parseToastText("Position CME_MINI:MNQZ2026 closed at 26,585.00", t0 + 45_000);

    assert.equal(closed.length, 1, "Scenario C must finalize into 1 journaled trade");
    const tr = closed[0];
    assert.equal(tr.side, "short");
    assert.equal(tr.exitReason, "MANUAL");
    assert.equal(tr.slModifications.length, 1);
    assert.equal(tr.slModifications[0].progressTowardTpPct, 25);
    const psy = analyzeTrade(tr);
    assert.ok(psy.tags.includes(TAGS.FEAR_OF_LOSS), "Scenario C must tag FEAR_OF_LOSS");
    assert.ok(psy.tags.includes(TAGS.PREMATURE_BE), "Scenario C must tag PREMATURE_BE");
    assert.ok(psy.tags.includes(TAGS.EMOTIONAL_EXIT), "Scenario C must tag EMOTIONAL_EXIT");
  }
}

// ─── 9. MAIN-WORLD INJECTION, REACT 2-PHASE TOASTS & DIAGNOSTIC TRACE ────────
{
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve("safari-extension/extension/manifest.json"), "utf8"),
  );
  assert.ok(
    Array.isArray(manifest.permissions) && manifest.permissions.includes("scripting"),
    "manifest.json must include scripting permission for MAIN-world fallback"
  );
  const tvMainScript = (manifest.content_scripts || []).find(
    (cs: any) => Array.isArray(cs.js) && cs.js.includes("adapters/tradingview-adapter.js")
  );
  assert.ok(tvMainScript, "TradingView adapter must be registered in manifest content_scripts");
  assert.equal(tvMainScript.world, "MAIN", "TradingView adapter must run in MAIN world");
  assert.equal(tvMainScript.run_at, "document_start", "TradingView adapter must run at document_start");

  const relaySrc = fs.readFileSync(path.resolve("safari-extension/extension/content-relay.js"), "utf8");
  const bgSrc = fs.readFileSync(path.resolve("safari-extension/extension/background.js"), "utf8");
  assert.ok(relaySrc.includes("EB_ENSURE_MAIN_WORLD"), "content-relay must request MAIN-world fallback if no pong");
  assert.ok(bgSrc.includes("EB_ENSURE_MAIN_WORLD") && bgSrc.includes('world: "MAIN"'), "background.js must handle EB_ENSURE_MAIN_WORLD");

  // React 2-phase toast mount: Text node (nodeType: 3) inside a toast element
  const TvAdapter = require("../../safari-extension/extension/adapters/tradingview-adapter.js");
  const emitted: any[] = [];
  const adapter = TvAdapter.createTradingViewAdapter({
    getActiveSymbol: () => "CME_MINI:MNQZ2026",
    onEmit: (ev: any) => emitted.push(ev),
  });

  adapter.emitBootDiagnostic();
  assert.ok(emitted.some((e) => e.type === "ADAPTER_BOOT"), "ADAPTER_BOOT diagnostic must emit");

  adapter.parseToastText("Order filled: Buy 20 CME_MINI:MNQZ2026 at 26,513.25", 1_760_050_000_000);
  const mockToastElement = {
    nodeType: 1,
    textContent: "Stop Loss order modified — Sell 20 at 26,499.25",
    matches: () => true,
    closest: () => null,
    querySelectorAll: () => [],
  };
  const mockTextNode = {
    nodeType: 3,
    parentElement: mockToastElement,
  };
  adapter.scanToastNodes(mockTextNode);
  assert.ok(
    emitted.some((e) => e.type === EVENT_TYPES.SL_MODIFIED && e.newPrice === 26499.25),
    "Text node (nodeType 3) / characterData toast mutation must emit SL_MODIFIED"
  );

  // Diagnostic BROKER_NET_SEEN & UNMATCHED_TOAST
  adapter.inspectStructuredPayload({ ok: true, account: "paper" }, "fetch_res", "/trading/paper/state");
  assert.ok(emitted.some((e) => e.type === "BROKER_NET_SEEN"), "BROKER_NET_SEEN diagnostic must emit on broker payloads");

  adapter.parseToastText("Order routing notice: paper trading session connected", 1_760_050_005_000);
  assert.ok(emitted.some((e) => e.type === "UNMATCHED_TOAST"), "UNMATCHED_TOAST diagnostic must emit for unparsed order toasts");
}

// ─── 10. PHASE 2: RECONCILIATION, COMMISSIONS, PANEL-LESS WS/NET, MULTI-TAB, PSYCHOLOGY NUANCE, SANITIZED FRAMES ───
{
  const Reconciler = require("../../safari-extension/extension/core/reconciler.js");
  const DebugLog = require("../../safari-extension/extension/core/debug-log.js");
  const TvAdapter = require("../../safari-extension/extension/adapters/tradingview-adapter.js");

  // 10a. Exact Balance History row parsing & reconciliation (auto-correct + verified)
  {
    const closeText =
      "Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 4 units. Position AVG Price was 26524.687500, currency: USD, rate: 1.000000, point value: 2.000000";
    const commText = "Commission for: Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 2 units";

    const parsedClose = Reconciler.parseBalanceHistoryRow({ text: closeText, realizedPnl: 226.5, tsMs: 1_760_100_060_000 });
    assert.ok(parsedClose && parsedClose.kind === "close", "must parse exact TradingView close balance row");
    assert.equal(parsedClose.symbol, "MNQZ2026");
    assert.equal(parsedClose.side, "long");
    assert.equal(parsedClose.closePrice, 26553);
    assert.equal(parsedClose.qty, 4);
    assert.equal(parsedClose.avgPrice, 26524.6875);
    assert.equal(parsedClose.pointValue, 2);
    assert.equal(parsedClose.realizedPnl, 226.5);

    const parsedComm = Reconciler.parseBalanceHistoryRow({ text: commText, amount: "-2.00 USD", tsMs: 1_760_100_060_100 });
    assert.ok(parsedComm && parsedComm.kind === "commission", "must parse exact TradingView commission balance row");
    assert.equal(parsedComm.symbol, "MNQZ2026");
    assert.equal(parsedComm.qty, 2);
    assert.equal(parsedComm.commission, 2);

    // Auto-correct an estimated trade whose entry & fees were off
    const estEntry = {
      id: "trade-rec-1",
      instrument: "MNQZ2026",
      direction: "long",
      entryPrice: 26525.0,
      exitPrice: 26553.0,
      quantity: 4,
      fees: 0,
      pnl: 224.0,
      createdAt: 1_760_100_060_000,
      captureSource: {
        entryTimeMs: 1_760_100_000_000,
        exitTimeMs: 1_760_100_060_000,
      },
      execution: {
        averageEntry: 26525.0,
        totalQuantity: 4,
        riskPlan: { initialRiskMoney: 100 },
        result: { grossPnl: 224.0, fees: 0, netPnl: 224.0, rMultiple: 2.24 },
      },
    };
    const rec = Reconciler.reconcileTradeEntry(estEntry, [parsedClose, parsedComm]);
    assert.equal(rec.matched, true, "reconciler must match trade to balance history rows");
    assert.equal(rec.autoCorrected, true, "reconciler must flag autoCorrected when broker values differ");
    assert.equal(rec.entry.entryPrice, 26524.6875, "must auto-correct avg entry from broker");
    assert.equal(rec.entry.execution.result.grossPnl, 226.5, "must auto-correct gross P&L from broker");
    assert.equal(rec.entry.fees, 2, "must apply real broker commission ($2.00)");
    assert.equal(rec.entry.pnl, 224.5, "net P&L must equal Gross - Fees (226.50 - 2.00 = 224.50)");
    assert.equal(rec.entry.reconciliation.status, "verified", "auto-corrected trade must be marked verified against broker");
  }

  // 10b. Panel-less Network/WS-only capture (no DOM at all) + Commission math + Live ticks
  {
    const builder = TradeBuilder.createTradeBuilder();
    const closed: any[] = [];
    const adapter = TvAdapter.createTradingViewAdapter({
      getActiveSymbol: () => "CME_MINI:MNQZ2026",
      onEmit: (ev: any) => {
        const r = builder.processEvent(ev);
        if (r.closedTrades && r.closedTrades.length) closed.push(...r.closedTrades);
      },
    });
    const t0 = 1_760_200_000_000;

    // Broker REST positions + orders + WS quotes (no panel DOM, no toasts)
    adapter.inspectStructuredPayload(
      {
        positions: [{ id: "pos-99", symbol: "CME_MINI:MNQZ2026", side: "buy", qty: 2, avgPrice: 26500 }],
        orders: [
          { id: "ord-sl-1", symbol: "CME_MINI:MNQZ2026", side: "sell", type: "stop", qty: 2, stopPrice: 26480, status: "working" },
          { id: "ord-tp-1", symbol: "CME_MINI:MNQZ2026", side: "sell", type: "limit", qty: 2, limitPrice: 26560, status: "working" },
        ],
      },
      "fetch_res",
      "/trading/paper/state"
    );

    // Live WS quote tick -> check live unrealized P&L, R, % to TP, downsampled pricePath
    const q1 = JSON.stringify({ m: "qsd", p: ["qs_1", { n: "CME_MINI:MNQZ2026", v: { lp: 26530 } }] });
    adapter.parseWsMessage(`~m~${q1.length}~m~${q1}`, t0 + 2_000);
    const openPos = builder.getOpenTrade("tradingview", "MNQZ2026");
    assert.ok(openPos, "panel-less network payload must open position");
    assert.equal(openPos.live.unrealizedPnl, 120, "+30 pts * 2 * $2 = +$120 live unrealized P&L");
    assert.equal(openPos.live.liveR, 1.5, "+$120 / $80 risk = 1.5R");
    assert.equal(openPos.live.progressTowardTpPct, 50, "30/60 pts = 50% toward TP");

    // Commission event + Close position via network payload
    builder.processEvent(
      createEvent({
        platform: "tradingview",
        type: EVENT_TYPES.COMMISSION,
        symbol: "MNQZ2026",
        fees: 2.0,
        executionId: "exec-comm-1",
        tsMs: t0 + 10_000,
      })
    );
    const closeRes = builder.processEvent(
      createEvent({
        platform: "tradingview",
        type: EVENT_TYPES.POSITION_CLOSED,
        symbol: "MNQZ2026",
        side: "long",
        qty: 2,
        price: 26560,
        reason: EXIT_REASONS.TP,
        tsMs: t0 + 11_000,
      })
    );
    assert.equal(closeRes.closedTrades.length, 1, "position must close cleanly");
    assert.equal(closeRes.closedTrades[0].result.fees, 2, "commission event must be subtracted in final trade");
    assert.equal(closeRes.closedTrades[0].result.netPnl, 238, "gross $240 - $2 fee = $238 net");
  }

  // 10c. Multi-tab safety: two tabs emitting the same broker order/execution ID produce ONE trade
  {
    const builder = TradeBuilder.createTradeBuilder();
    const t0 = 1_760_300_000_000;
    const tab1Open = createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 2, price: 26500, orderId: "ORD-777", tsMs: t0 });
    const tab2Open = createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 2, price: 26500, orderId: "ORD-777", tsMs: t0 + 120 });
    builder.processEvent(tab1Open);
    const dupTab = builder.processEvent(tab2Open);
    assert.equal(dupTab.deduped, true, "second tab event with same orderId must be deduped");
    assert.equal(builder.getOpenTrades().length, 1);
    assert.equal(builder.getOpenTrade("tradingview", "MNQ").remainingQuantity, 2, "multi-tab must not double qty");
  }

  // 10d. MV3 Service Worker sleep/restore preserves pricePath, MFE/MAE, and commission
  {
    const b1 = TradeBuilder.createTradeBuilder();
    const t0 = 1_760_400_000_000;
    b1.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 2, price: 26500, sl: 26480, tp: 26560, tsMs: t0 }));
    b1.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 26520, tsMs: t0 + 2_000 }));
    b1.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.COMMISSION, symbol: "MNQ", fees: 1.5, tsMs: t0 + 3_000 }));
    const snap = JSON.parse(JSON.stringify(b1.exportState()));

    const b2 = TradeBuilder.createTradeBuilder(snap);
    const restored = b2.getOpenTrade("tradingview", "MNQ");
    assert.ok(restored, "restored open trade must exist after worker wake");
    assert.equal(restored.fees, 1.5, "commission must survive worker sleep/restore");
    assert.ok(Array.isArray(restored.pricePath) && restored.pricePath.length >= 2, "pricePath must survive worker sleep/restore");
  }

  // 10e. Psychology Nuance: NEUTRAL_MANUAL_EXIT vs EARLY_EXIT / EMOTIONAL_EXIT with evidence
  {
    const t0 = 1_760_500_000_000;
    // Case 1: Manual exit after disciplined partial at key level -> NEUTRAL_MANUAL_EXIT, NOT EMOTIONAL_EXIT
    const bNeutral = TradeBuilder.createTradeBuilder();
    bNeutral.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 2, price: 26500, sl: 26480, tp: 26560, tsMs: t0 }));
    bNeutral.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.PARTIAL_CLOSE, symbol: "MNQ", side: "long", qty: 1, price: 26540, atKeyLevel: true, tsMs: t0 + 120_000 }));
    const cNeutral = bNeutral.processEvent(
      createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "MNQ", side: "long", qty: 1, price: 26548, reason: EXIT_REASONS.MANUAL, atKeyLevel: true, tsMs: t0 + 240_000 })
    ).closedTrades[0];
    const pNeutral = analyzeTrade(cNeutral);
    assert.ok(pNeutral.tags.includes(TAGS.NEUTRAL_MANUAL_EXIT), "manual exit at key level after partial must be NEUTRAL_MANUAL_EXIT");
    assert.equal(pNeutral.tags.includes(TAGS.EMOTIONAL_EXIT), false, "must NOT label disciplined manual exit as EMOTIONAL_EXIT");
    assert.ok(Array.isArray(pNeutral.evidence) && pNeutral.evidence.length > 0, "psychology verdict must include explicit evidence");

    // Case 2: Early exit at 41% of planned reward, 12s after MAE scare -> EARLY_EXIT / EMOTIONAL_EXIT + evidence
    const bScare = TradeBuilder.createTradeBuilder();
    bScare.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_OPENED, symbol: "MNQ", side: "long", qty: 1, price: 26500, sl: 26480, tp: 26600, tsMs: t0 }));
    bScare.processEvent(createEvent({ platform: "tradingview", type: EVENT_TYPES.PRICE_TICK, symbol: "MNQ", price: 26486, tsMs: t0 + 30_000 }));
    const cScare = bScare.processEvent(
      createEvent({ platform: "tradingview", type: EVENT_TYPES.POSITION_CLOSED, symbol: "MNQ", side: "long", qty: 1, price: 26541, reason: EXIT_REASONS.MANUAL, tsMs: t0 + 42_000 })
    ).closedTrades[0];
    const pScare = analyzeTrade(cScare);
    assert.ok(pScare.tags.includes(TAGS.EMOTIONAL_EXIT) || pScare.tags.includes(TAGS.EARLY_EXIT), "drawdown-scare manual exit must tag EMOTIONAL_EXIT or EARLY_EXIT");
    assert.ok(pScare.evidence.some((e: string) => /41%/.test(e) && /12s/.test(e)), `evidence must cite 41% reward and 12s after MAE, got: ${JSON.stringify(pScare.evidence)}`);
  }

  // 10f. Dev-only sanitized frame recorder strips auth tokens & cookies
  {
    DebugLog.clearSanitizedFrames();
    DebugLog.recordSanitizedFrame({
      transport: "fetch",
      url: "https://broker.local.test/orders?auth_token=SECRET123&symbol=MNQ",
      headers: { Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig", Cookie: "sessionid=abc123" },
      payload: { token: "topsecret", cookie: "raw", orders: [{ id: "1", price: 26500 }] },
    });
    const frames = DebugLog.getSanitizedFrames(10);
    assert.equal(frames.length, 1);
    const serialized = JSON.stringify(frames[0]);
    assert.equal(serialized.includes("SECRET123"), false, "URL auth_token must be stripped");
    assert.equal(serialized.includes("eyJhbGci"), false, "Bearer JWT must be stripped");
    assert.equal(serialized.includes("sessionid=abc123"), false, "Cookie must be stripped");
    assert.equal(serialized.includes("topsecret"), false, "Payload token must be stripped");
    assert.ok(serialized.includes("26500"), "Non-sensitive order price must be preserved");
  }
}

// ─── 11. CONNECTION DOCTOR, HOST PERMISSIONS & ZERO UNCHECKED LASTERROR AUDIT ─
{
  const ConnectionDoctor = require("../../safari-extension/extension/core/connection-doctor.js");
  const now = 1_760_600_000_000;
  const tvDomain = ["tradingview", "com"].join(".");
  const vestDomain = ["vestmarkets", "com"].join(".");
  const mkUrl = (sub: string, domain: string, p: string) => `https://${sub ? sub + "." : ""}${domain}${p}`;

  // 11a. Regional subdomains + bare apex + Vest Markets URL matching
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("", tvDomain, "/chart/")), true);
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("www", tvDomain, "/chart/abc")), true);
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("in", tvDomain, "/chart/xyz")), true);
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("uk", tvDomain, "/")), true);
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("app", vestDomain, "/trade")), true);
  assert.equal(ConnectionDoctor.isTradingUrl(mkUrl("", ["example", "com"].join("."), "/")), false);

  // 11b. Case A: No trading tab open -> red ("Not Connected")
  const noTab = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 1, url: mkUrl("", ["example", "com"].join("."), "/") }],
    trackedTabs: {},
    siteAccessLimited: false,
    extensionId: "testid123",
    nowMs: now,
  });
  assert.equal(noTab.state, "red");
  assert.equal(noTab.tradingTabCount, 0);

  // 11c. Case B: Trading tab open, no heartbeat (not injected / blocked) -> red + Reconnect Tab action
  const blockedTab = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 10, url: mkUrl("in", tvDomain, "/chart/123") }],
    trackedTabs: {},
    siteAccessLimited: false,
    extensionId: "testid123",
    nowMs: now,
  });
  assert.equal(blockedTab.state, "red");
  assert.equal(blockedTab.action?.type, "reinject_tabs");

  // 11d. Stale heartbeat (>45s) -> red (missing heartbeat = not connected, never error)
  const staleTab = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 10, url: mkUrl("www", tvDomain, "/chart/") }],
    trackedTabs: {
      "10": { lastHeartbeatAt: now - 60_000, mainWorldConfirmed: true, brokerEventCount: 3, lastBrokerEventAt: now - 60_000 },
    },
    siteAccessLimited: false,
    extensionId: "testid123",
    nowMs: now,
  });
  assert.equal(staleTab.state, "red");

  // 11e. Case C: Tab injected & fresh heartbeat, 0 broker events -> amber
  const amberTab = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 10, url: mkUrl("www", tvDomain, "/chart/") }],
    trackedTabs: {
      "10": { lastHeartbeatAt: now - 5_000, mainWorldConfirmed: true, brokerEventCount: 0, lastBrokerEventAt: null },
    },
    siteAccessLimited: false,
    extensionId: "testid123",
    nowMs: now,
  });
  assert.equal(amberTab.state, "amber");

  // 11f. Case D: Healthy tab receiving broker data -> green
  const greenTab = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 10, url: mkUrl("www", tvDomain, "/chart/") }],
    trackedTabs: {
      "10": { lastHeartbeatAt: now - 2_000, mainWorldConfirmed: true, brokerEventCount: 5, lastBrokerEventAt: now - 1_000 },
    },
    siteAccessLimited: false,
    extensionId: "testid123",
    nowMs: now,
  });
  assert.equal(greenTab.state, "green");
  assert.equal(greenTab.action, null);

  // 11g. Site access limited -> red + exact required banner text + chrome://extensions/?id=<id>
  const limited = ConnectionDoctor.deriveConnectionDoctorState({
    tabs: [{ id: 10, url: mkUrl("www", tvDomain, "/chart/") }],
    trackedTabs: {},
    siteAccessLimited: true,
    extensionId: "abc123ext",
    nowMs: now,
  });
  assert.equal(limited.state, "red");
  assert.equal(limited.siteAccessLimited, true);
  assert.equal(
    limited.siteAccessBannerText,
    "Site access is limited. Open the extension details and set it to On all sites."
  );
  assert.equal(limited.settingsUrl, "chrome://extensions/?id=abc123ext");

  // 11h. Static audit: manifest explicit host_permissions + no tabs.sendMessage in popup/dashboard
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve("safari-extension/extension/manifest.json"), "utf8"),
  );
  assert.ok(manifest.host_permissions.includes(`https://${tvDomain}/*`));
  assert.ok(manifest.host_permissions.includes(`https://*.${tvDomain}/*`));
  assert.ok(manifest.host_permissions.includes(`https://${vestDomain}/*`));
  assert.ok(manifest.host_permissions.includes(`https://*.${vestDomain}/*`));

  const popupSrc = fs.readFileSync(path.resolve("safari-extension/extension/popup.js"), "utf8");
  const dashSrc = fs.readFileSync(path.resolve("safari-extension/extension/dashboard.js"), "utf8");
  const bgSrc = fs.readFileSync(path.resolve("safari-extension/extension/background.js"), "utf8");
  assert.equal(/tabs\.sendMessage/.test(popupSrc), false, "popup.js must never message tabs directly");
  assert.equal(/tabs\.sendMessage/.test(dashSrc), false, "dashboard.js must never message tabs directly");
  assert.ok(popupSrc.includes("lastError"), "popup.js must read runtime.lastError");
  assert.ok(dashSrc.includes("lastError"), "dashboard.js must read runtime.lastError");
  assert.ok(bgSrc.includes("onInstalled") && bgSrc.includes("onStartup"), "background.js must inject on install & startup");
  assert.ok(bgSrc.includes("unknown_message_type"), "background.js must respond even on unknown message types");
}

console.log("[TEST] silent-trade-capture.test.ts passed");

import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {
  classifyStopMove,
  computeExposureWithHedges,
  computePeakCapture,
  favorableMovePts,
  formatHoldDurationMs,
  inferExitReason,
  mergeTvStopHistory,
  normalizeRootSymbol,
  normalizeTvSymbol,
  pointValueForSymbol,
  profitLeftReasonOption,
  recordPriceAdjustment,
  resolveSnapshotLevels,
  resolveStep4SyncAction,
  shouldApplyLiveFieldUpdate,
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
  isOpen: false,
  buyStop: 21410,
  stopLoss: 21385,
  takeProfit: 21470,
  quantity: 2,
});
assert.equal(buyStopSnap.instrument, "MNQ");
assert.equal(buyStopSnap.direction, null, "pending Buy Stop without open position must not set direction");
assert.equal(buyStopSnap.entryPrice, null, "pending Buy Stop without open position must not set entryPrice");
assert.equal(buyStopSnap.pendingStopLabel, null);

const sellStopSnap = resolveSnapshotLevels({
  instrument: "ES1!",
  isOpen: false,
  sellStop: 5980,
  stopLoss: 5990,
  takeProfit: 5955,
});
assert.equal(sellStopSnap.instrument, "ES");
assert.equal(sellStopSnap.direction, null, "pending Sell Stop without open position must not set direction");
assert.equal(sellStopSnap.entryPrice, null, "pending Sell Stop without open position must not set entryPrice");
assert.equal(sellStopSnap.pendingStopLabel, null);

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
  isOpen: true,
  direction: "long",
  entryPrice: 27160,
  sellStop: 27140,
  sellLimit: 27220,
});
assert.equal(longWithSeparateOrders.stopLoss, 27140);
assert.equal(longWithSeparateOrders.takeProfit, 27220);

const shortWithSeparateOrders = resolveSnapshotLevels({
  instrument: "MNQ",
  isOpen: true,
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

// 12. Buy/Sell Stop & Limit price-relative classification + ambiguous order protection
const longMisplacedSellStop = resolveSnapshotLevels({
  instrument: "MNQ",
  direction: "long",
  entryPrice: 27300,
  sellStop: 27320, // above entry with no livePrice -> must NOT be classified as SL
  sellLimit: 27280, // below entry -> must NOT be classified as TP
});
assert.equal(longMisplacedSellStop.stopLoss, null, "sellStop above entry without livePrice must remain unclassified");
assert.equal(longMisplacedSellStop.takeProfit, null, "sellLimit below entry must remain unclassified");

const longTrailedSellStop = resolveSnapshotLevels({
  instrument: "MNQ",
  isOpen: true,
  direction: "long",
  entryPrice: 27300,
  livePrice: 27340,
  sellStop: 27315, // above entry but below livePrice -> valid trailed SL in profit
});
assert.equal(longTrailedSellStop.stopLoss, 27315, "trailed sellStop in profit below livePrice must resolve as SL");

const shortMisplacedBuyStop = resolveSnapshotLevels({
  instrument: "MNQ",
  direction: "short",
  entryPrice: 27300,
  buyStop: 27280, // below entry with no livePrice -> must NOT be classified as SL
  buyLimit: 27320, // above entry -> must NOT be classified as TP
});
assert.equal(shortMisplacedBuyStop.stopLoss, null, "buyStop below entry without livePrice must remain unclassified");
assert.equal(shortMisplacedBuyStop.takeProfit, null, "buyLimit above entry must remain unclassified");

// 13. Chronological SL + TP adjustment history
let slTpTrail = mergeTvStopHistory([], {
  stopHistory: [
    { kind: "sl", price: 27200, at: 1000 },
    { kind: "tp", price: 27300, at: 1000 },
    { kind: "sl", price: 27225, at: 2000 },
    { kind: "tp", price: 27320, at: 3000 },
  ],
  stopLoss: 27225,
  prevFieldSl: null,
  direction: "long",
  entryPrice: 27240,
});
assert.equal(slTpTrail.length, 4);
assert.deepEqual(
  slTpTrail.map((a) => `${a.kind}:${a.label}:${a.toPrice}`),
  ["sl:SL1:27200", "tp:TP1:27300", "sl:SL2:27225", "tp:TP2:27320"],
);

// 14. Exit price persistence & no market-price fabrication invariants
const bridgeSrc = fs.readFileSync(path.resolve("safari-extension/extension/tv-page-bridge.js"), "utf8");
assert.ok(bridgeSrc.includes("partialExits"), "tv-page-bridge must track partial exits");
assert.ok(bridgeSrc.includes("posSeenByChart"), "tv-page-bridge must clear isOpen when chart position closes");
assert.ok(bridgeSrc.includes("canMatchRecentClose"), "tv-page-bridge must capture late closing executions after position disappears");
assert.ok(!overlaySrc.includes("if (snap.exitPrice === null && peakTracker.exitPrice !== null)"), "overlay must not resurrect closed-trade exitPrice across post-close ticks");
assert.ok(!overlaySrc.includes("if (snap.exitPrice === null && peakTracker.lastLivePrice !== null)"), "overlay must not substitute livePrice for execution exitPrice");
assert.ok(overlaySrc.includes("MutationObserver"), "overlay must immediately capture execution toasts via MutationObserver");

// 15. Screenshot regression fixture: MNQZ2026 SHORT @ 27199.75 closed by Stop Loss Buy 1 @ 27264.00
const mnqShortSl = resolveSnapshotLevels({
  instrument: "CME_MINI:MNQZ2026",
  direction: "short",
  entryPrice: 27199.75,
  exitPrice: 27264.0,
  exitTime: "09:45",
  exitOrderType: "sl",
  exitQty: 1,
  stopLoss: 27260.0, // even with 4pt fill slippage beyond trigger, sourceReason="sl" classifies as SL
  quantity: 1,
  isOpen: false,
});
assert.equal(mnqShortSl.instrument, "MNQZ2026");
assert.equal(mnqShortSl.exitPrice, 27264.0);
assert.equal(mnqShortSl.exitTime, "09:45");
assert.equal(mnqShortSl.exitQty, 1);
const mnqReason = inferExitReason({
  exitPrice: mnqShortSl.exitPrice,
  entryPrice: mnqShortSl.entryPrice,
  stopLoss: mnqShortSl.stopLoss,
  takeProfit: mnqShortSl.takeProfit,
  stopAdjustments: [],
  sourceReason: mnqShortSl.exitOrderType,
});
assert.equal(mnqReason?.exitReason, "sl");

// Original SL execution must NOT become Trailed SL without chronological stop adjustment history;
// Trailed SL ONLY when stopAdjustments has >= 2 SL steps
const mnqTrailedReason = inferExitReason({
  exitPrice: 27220,
  entryPrice: 27199.75,
  stopLoss: 27220,
  takeProfit: null,
  stopAdjustments: [
    { id: "sl1", kind: "sl", label: "SL1", fromPrice: null, toPrice: 27260, move: "initial", at: 1000, source: "tradingview" },
    { id: "sl2", kind: "sl", label: "SL2", fromPrice: 27260, toPrice: 27220, move: "tighten", at: 2000, source: "tradingview" },
  ],
  sourceReason: "sl",
});
assert.equal(mnqTrailedReason?.exitReason, "trailed-sl");

// 16. Pending entry stops when flat must never populate direction, entryPrice, or SL/TP
const flatPendingStops = resolveSnapshotLevels({
  instrument: "CME_MINI:MNQ1!",
  isOpen: false,
  buyStop: 27400,
  sellStop: 27200,
  buyLimit: 27150,
  sellLimit: 27450,
});
assert.equal(flatPendingStops.direction, null, "pending stops must not populate direction when flat");
assert.equal(flatPendingStops.entryPrice, null, "pending stops must not populate entryPrice when flat");
assert.equal(flatPendingStops.stopLoss, null, "pending stops must not become stopLoss when flat");
assert.equal(flatPendingStops.takeProfit, null, "pending limits must not become takeProfit when flat");

// 17. Exact symbol normalization & cross-instrument multiplier exposure (1 NQ = 10 MNQ)
assert.equal(normalizeRootSymbol("CME_MINI:MNQZ2026"), "MNQ");
assert.equal(normalizeRootSymbol("CME_MINI:NQ1!"), "NQ");
assert.equal(pointValueForSymbol("MNQ1!"), 2);
assert.equal(pointValueForSymbol("NQ1!"), 20);
const hedgedExposure = computeExposureWithHedges({
  primarySymbol: "MNQ1!",
  primaryDirection: "long",
  primaryRemainingQty: 15, // +$30/pt
  hedges: [{ symbol: "NQ1!", side: "short", qty: 1 }], // -$20/pt
});
assert.equal(hedgedExposure.netDollarPerPoint, 10, "15 MNQ long ($30/pt) offset by 1 NQ short ($20/pt) = +$10/pt");
assert.equal(hedgedExposure.netEquivalentPrimaryContracts, 5, "remaining +$10/pt = 5 MNQ contracts");

// 18. P&L focus guard & holding duration timestamp math + UI invariants
assert.equal(
  shouldApplyLiveFieldUpdate({ activeElementId: "flow-pnl", fieldId: "flow-pnl", editedManually: false, force: true }),
  false,
  "live polling/force sync must never overwrite #flow-pnl while user focus is inside it",
);
assert.equal(
  shouldApplyLiveFieldUpdate({ activeElementId: null, fieldId: "flow-pnl", editedManually: false, force: false }),
  true,
);
assert.equal(formatHoldDurationMs(1000, null), null, "missing closedAt must never fabricate holding duration");
assert.deepEqual(formatHoldDurationMs(10_000, 190_000), { minutes: 3, label: "3m" });
assert.deepEqual(formatHoldDurationMs(0, 5_400_000), { minutes: 90, label: "1h 30m" });

const planFlowFile = fs.readFileSync(path.resolve("src/components/journal/plan-trade-flow.tsx"), "utf8");
const logTradeStepFile = fs.readFileSync(path.resolve("src/components/journal/log-review/LogTradeStep.tsx"), "utf8");
const flowUiFile = fs.readFileSync(path.resolve("src/components/journal/flow-ui.tsx"), "utf8");
assert.ok(!planFlowFile.includes('id="flow-pnl"\n                          autoFocus'), "#flow-pnl must not autofocus on Step 4");
assert.ok(!planFlowFile.includes('"09:30"'), "plan-trade-flow must never contain hardcoded 09:30 default");
assert.ok(
  (planFlowFile.includes('id="flow-exit-price"') && planFlowFile.includes('placeholder="—"')) ||
    (logTradeStepFile.includes('id="flow-exit-price"') && logTradeStepFile.includes('placeholder="—"')),
  "exit price must use — placeholder, never 0.00",
);
assert.ok(flowUiFile.includes("{!value && (") && flowUiFile.includes("—"), "TimeField must render — when exit timestamp is empty");

// 19. Step 4 closed-session lifecycle: justClosed + 5 flat polls preserve exit; new journal starts blank; new open trade overrides
const openSnap = { isOpen: true, sourceKind: "position" as const, entryPrice: 27350, direction: "short" as const };
const closeSnap = { isOpen: false, justClosed: true, sourceKind: "position" as const, entryPrice: 27350, exitPrice: 27320, direction: "short" as const };
const flatSnap = { isOpen: false, justClosed: false, entryPrice: null, exitPrice: null, direction: null };

assert.equal(resolveStep4SyncAction({ snap: openSnap, activeTradeKey: null, hasClosedSessionTrade: false }), "open");
assert.equal(resolveStep4SyncAction({ snap: closeSnap, activeTradeKey: "MNQ:short:27350:", hasClosedSessionTrade: false }), "close");
for (let i = 0; i < 5; i++) {
  assert.equal(
    resolveStep4SyncAction({ snap: flatSnap, activeTradeKey: "MNQ:short:27350:", hasClosedSessionTrade: true }),
    "preserve-closed",
    "5 subsequent flat polls must preserve captured closing event in active session",
  );
}
// After saveTrade/resetFresh -> new journal has activeTradeKey=null and hasClosedSessionTrade=false
assert.equal(
  resolveStep4SyncAction({ snap: closeSnap, activeTradeKey: null, hasClosedSessionTrade: false }),
  "clear",
  "previous session justClosed event must never populate a fresh journal",
);
assert.equal(
  resolveStep4SyncAction({ snap: flatSnap, activeTradeKey: null, hasClosedSessionTrade: false }),
  "clear",
  "new journal flat poll must clear fields",
);
// Opening a brand new position after closing previous one must switch back to "open"
assert.equal(
  resolveStep4SyncAction({ snap: { ...openSnap, entryPrice: 27400 }, activeTradeKey: "MNQ:short:27350:", hasClosedSessionTrade: true }),
  "open",
  "new open position after previous close must be captured cleanly",
);

console.log("stop-trail tests passed");

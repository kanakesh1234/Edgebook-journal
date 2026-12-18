import { strict as assert } from "node:assert";
import { OrderEngine } from "../../src/lib/backtesting/engine/order-engine.ts";
import { instrumentBySymbol } from "../../src/lib/backtesting/instruments.ts";
import { sanitizeDrawingsForSave } from "../../src/lib/backtesting/persistence.ts";

// 1) OrderEngine: partial close scales remaining mae/mfe and getter returns cloned positions
const eng = new OrderEngine(instrumentBySymbol("NQ")!);
eng.executeMarket("buy", 2, 20000, 60, 19980, 20040);
eng.processCandle({ time: 120, open: 20000, high: 20020, low: 19990, close: 20010, volume: 10 });
const beforePartial = eng.openPositions[0];
assert.equal(beforePartial.quantity, 2);
const origMae = beforePartial.mae;
const origMfe = beforePartial.mfe;

// Mutating returned snapshot must NOT mutate internal engine state
beforePartial.quantity = 999;
assert.equal(eng.openPositions[0].quantity, 2, "openPositions getter returns defensive clones");

// Partial close 1 of 2 contracts scales MAE/MFE by 0.5
eng.executeMarket("sell", 1, 20010, 180);
const afterPartial = eng.openPositions[0];
assert.equal(afterPartial.quantity, 1);
assert.equal(afterPartial.mae, origMae * 0.5, "partial close scales remaining MAE");
assert.equal(afterPartial.mfe, origMfe * 0.5, "partial close scales remaining MFE");

// 2) OrderEngine.hydrateState restores open positions (with SL/TP) and pending orders cleanly
const restored = new OrderEngine(instrumentBySymbol("NQ")!);
restored.hydrateState({
  openPositions: eng.openPositions,
  pendingOrders: [
    {
      id: "ord-pending-1",
      symbol: "NQ",
      side: "sell",
      type: "limit",
      quantity: 1,
      price: 20030,
      stopLoss: 20050,
      takeProfit: 19990,
      status: "pending",
      submittedAt: 180,
      filledAt: null,
      filledPrice: null,
      cancelledAt: null,
    },
  ],
});
assert.equal(restored.openPositions.length, 1);
assert.equal(restored.openPositions[0].stopLoss, 19980);
assert.equal(restored.pendingOrders.length, 1);
assert.equal(restored.pendingOrders[0].price, 20030);

// Pending limit fills on next candle touching 20030 and nets out the restored 1-lot long
const fillTrades = restored.processCandle({ time: 240, open: 20010, high: 20035, low: 20005, close: 20025, volume: 12 });
assert.equal(fillTrades.length, 1);
assert.equal(fillTrades[0].exitPrice, 20030);
assert.equal(restored.openPositions.length, 0);

// 3) sanitizeDrawingsForSave strips temporary measure drawings while preserving user drawings
const cleaned = sanitizeDrawingsForSave({
  NQ: [
    { id: "d1", type: "trend-line", points: [{ time: 60, price: 20000 }, { time: 120, price: 20020 }], color: "#2962FF", lineWidth: 2 },
    { id: "d2", type: "measure", temp: true, points: [{ time: 60, price: 20000 }, { time: 120, price: 20010 }], color: "#2962FF", lineWidth: 1 },
  ],
});
assert.equal(cleaned.NQ.length, 1);
assert.equal(cleaned.NQ[0].id, "d1");

// 4) In-memory IndexedDB + localStorage persistence round-trip (drawings, positions, orders, bulk delete)
const idbMap = new Map<string, unknown>();
const lsMap = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => lsMap.get(k) ?? null,
  setItem: (k: string, v: string) => { lsMap.set(k, v); },
  removeItem: (k: string) => { lsMap.delete(k); },
};
(globalThis as Record<string, unknown>).indexedDB = {
  open: () => {
    const req: Record<string, unknown> = {
      result: {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => ({}),
        transaction: () => ({
          objectStore: () => ({
            put: (v: { id: string }) => {
              idbMap.set(v.id, JSON.parse(JSON.stringify(v)));
              const r: Record<string, unknown> = {};
              queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
              return r;
            },
            get: (id: string) => {
              const r: Record<string, unknown> = { result: idbMap.get(id) };
              queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
              return r;
            },
            getAll: () => {
              const r: Record<string, unknown> = { result: [...idbMap.values()] };
              queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
              return r;
            },
            delete: (id: string) => {
              idbMap.delete(id);
              const r: Record<string, unknown> = {};
              queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
              return r;
            },
          }),
        }),
      },
    };
    queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
    return req;
  },
};

const { useBacktest } = await import("../../src/lib/backtesting/store.ts");
const { listBacktestSessions, sessionToSummary } = await import("../../src/lib/backtesting/persistence.ts");

const S = () => useBacktest.getState();
const mkCfg = (name: string, strategy?: { strategyId: string; strategyName: string }) => ({
  instrumentSymbol: "NQ",
  sessionName: name,
  ...(strategy ?? {}),
  instruments: ["NQ"],
  sessionId: "custom" as never,
  accountType: "static" as never,
  startingBalance: 50000,
  currency: "USD" as never,
  periodStartUtc: "2026-10-01T00:00:00Z",
  periodEndUtc: "2026-10-02T00:00:00Z",
  timeframe: "1m" as never,
});

// Create session 1 with drawing + open position + pending order + temp measure + strategy metadata
S().initSession(mkCfg("Session One", { strategyId: "strat-orb", strategyName: "Opening Range Break" }) as never);
S().setCandleData("NQ", [{ time: 60, open: 20000, high: 20020, low: 19990, close: 20010, volume: 5 }]);
useBacktest.setState({ currentTime: 60, status: "paused" });
S().updateVisibleCandles();
S().addDrawing("NQ", { id: "keep-1", type: "horizontal-line", points: [{ time: 60, price: 20010 }], color: "#2962FF", lineWidth: 2 });
S().addDrawing("NQ", { id: "temp-1", type: "measure", temp: true, points: [{ time: 60, price: 20000 }, { time: 60, price: 20010 }], color: "#2962FF", lineWidth: 1 });
S().placeOrder("buy", 1, { stopLoss: 19980, takeProfit: 20060 });
S().placeOrder("buy", 1, { type: "limit", price: 19995 });
const id1 = S().sessionId!;
await S().saveSession();

// Create session 2 so we can test bulk delete
S().initSession(mkCfg("Session Two") as never);
const id2 = S().sessionId!;
await S().saveSession();

const listed = await listBacktestSessions();
assert.equal(listed.length, 2, "both sessions saved to IndexedDB");
const persistedOne = listed.find((s) => s.id === id1);
assert.ok(persistedOne);
const summaryOne = sessionToSummary(persistedOne);
assert.equal(summaryOne.strategyId, "strat-orb", "session summary preserves strategyId");
assert.equal(summaryOne.strategyName, "Opening Range Break", "session summary preserves strategyName");

// Reset in-memory store, then reload session 1 and verify drawings + open position + pending order + strategy restored
S().reset();
await S().loadSession(id1);
assert.equal(S().config?.strategyId, "strat-orb", "loaded config preserves strategyId");
assert.equal(S().config?.strategyName, "Opening Range Break", "loaded config preserves strategyName");
assert.equal(S().drawings.NQ.length, 1, "temp drawing stripped, real drawing persisted");
assert.equal(S().drawings.NQ[0].id, "keep-1");
assert.equal(S().openPositions.length, 1, "open position restored on reload");
assert.equal(S().openPositions[0].stopLoss, 19980);
assert.equal(S().pendingOrders.length, 1, "working pending order restored on reload");
assert.equal(S().pendingOrders[0].price, 19995);

// Bulk delete both sessions at once
await S().deleteSessions([id1, id2]);
assert.equal((await listBacktestSessions()).length, 0, "bulk delete removes all selected sessions");
assert.equal(S().sessionId, null, "active session resets when included in bulk delete");

console.log("session-persistence tests passed");

import test from "node:test";
import assert from "node:assert/strict";
import { MIN_KELLY_TRADES, computeSizingGuidance } from "@/lib/dashboard-advice";
import type { JournalEntry } from "@/lib/types";

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  const baseTs = Date.parse("2026-12-01T14:35:00Z");
  return {
    id: overrides.id ?? "t-1",
    date: "2026-12-01",
    pnl: 100,
    rr: 1,
    instrument: "MNQ",
    direction: "long",
    setup: "Silver Bullet",
    notes: "",
    images: [],
    entryTime: "09:35",
    exitTime: "09:55",
    entryPrice: 20000,
    exitPrice: 20010,
    stopLoss: 19990,
    initialStopLoss: 19990,
    takeProfit: 20020,
    quantity: 1,
    rMultiple: 1,
    createdAt: baseTs,
    updatedAt: baseTs + 1200_000,
    ...overrides,
  };
}

test("Phase 0B: under 30 trades uses drawdown cap only (never Kelly) and computes exact contracts", () => {
  // MNQ ($2/pt) with 10-pt stop = $20/contract risk
  const entries = [makeEntry({ instrument: "MNQ", entryPrice: 20000, initialStopLoss: 19990, quantity: 1 })];
  const g = computeSizingGuidance({
    entries,
    remainingRoomDollars: 1000,
    urgent: false,
    rTradeCount: MIN_KELLY_TRADES - 1,
    meanR: 0.6,
    kellySafeDollars: 35,
  });
  assert.equal(g.kellyUsed, false);
  assert.equal(g.source, "dd_cap_only");
  assert.equal(g.riskDollars, 80);
  assert.equal(g.typicalStopRiskDollars, 20);
  assert.equal(g.contracts, 4);
});

test("Phase 0B: no positive edge (meanR <= 0) never suggests Kelly, falls back to DD cap only", () => {
  const entries = [makeEntry({ instrument: "MNQ", entryPrice: 20000, initialStopLoss: 19980, quantity: 1 })];
  const g = computeSizingGuidance({
    entries,
    remainingRoomDollars: 1000,
    urgent: true,
    rTradeCount: 45,
    meanR: -0.1,
    kellySafeDollars: 50,
  });
  assert.equal(g.kellyUsed, false);
  assert.equal(g.source, "dd_cap_only");
  assert.equal(g.riskDollars, 60);
  assert.equal(g.contracts, 1);
});

test("Phase 0B: >=30 trades with positive edge uses min(quarter-Kelly, safe DD share)", () => {
  // MES ($5/pt) with 4-pt stop = $20/contract risk
  const entries = [makeEntry({ instrument: "MES", entryPrice: 5500, initialStopLoss: 5496, quantity: 1 })];
  const g = computeSizingGuidance({
    entries,
    remainingRoomDollars: 1000,
    urgent: false,
    rTradeCount: 40,
    meanR: 0.4,
    kellySafeDollars: 45,
  });
  assert.equal(g.kellyUsed, true);
  assert.equal(g.source, "kelly_and_dd");
  assert.equal(g.riskDollars, 45);
  assert.equal(g.contracts, 2);

  const gCappedByDd = computeSizingGuidance({
    entries,
    remainingRoomDollars: 1000,
    urgent: false,
    rTradeCount: 40,
    meanR: 0.4,
    kellySafeDollars: 150,
  });
  assert.equal(gCappedByDd.kellyUsed, true);
  assert.equal(gCappedByDd.riskDollars, 80);
  assert.equal(gCappedByDd.contracts, 4);
});

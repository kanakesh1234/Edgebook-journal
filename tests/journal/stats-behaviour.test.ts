import assert from "node:assert/strict";
import {
  computeInsights,
  computePostLossWait,
  computeSlices,
  computeTradeOrdinalStats,
  parseClockMinutes,
  parseHoldMinutes,
} from "../../src/lib/stats-behaviour.ts";
import type { JournalEntry } from "../../src/lib/types.ts";

function makeEntry(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: overrides.id ?? "t1",
    date: overrides.date ?? "2026-10-08",
    pnl: overrides.pnl ?? 100,
    rr: overrides.rr === undefined ? 1 : overrides.rr,
    instrument: overrides.instrument ?? "MNQ",
    direction: overrides.direction ?? "long",
    setup: overrides.setup ?? "ORB",
    notes: "",
    images: [],
    createdAt: overrides.createdAt ?? 1,
    updatedAt: overrides.updatedAt ?? 1,
    ...overrides,
  };
}

{
  assert.equal(parseClockMinutes("09:30"), 570);
  assert.equal(parseClockMinutes("25:00"), null);
  assert.equal(parseHoldMinutes(makeEntry({ entryTime: "09:30", exitTime: "09:45" })), 15);
  assert.equal(parseHoldMinutes(makeEntry({ holdDuration: "30 seconds" })), 0.5);
}

{
  const entries: JournalEntry[] = [
    makeEntry({ id: "1", date: "2026-10-08", entryTime: "09:35", exitTime: "09:45", pnl: -200, rr: -1, instrument: "MNQ", direction: "long" }),
    makeEntry({ id: "2", date: "2026-10-08", entryTime: "09:47", exitTime: "09:55", pnl: -250, rr: -1.25, instrument: "MNQ", direction: "short" }),
    makeEntry({ id: "3", date: "2026-10-08", entryTime: "10:10", exitTime: "10:30", pnl: 400, rr: 2, instrument: "ES", direction: "long" }),
    makeEntry({ id: "4", date: "2026-10-09", entryTime: "09:40", exitTime: "10:00", pnl: 300, rr: 1.5, instrument: "MNQ", direction: "long" }),
    makeEntry({ id: "5", date: "2026-10-09", entryTime: "10:15", exitTime: "10:30", pnl: 200, rr: 1.0, instrument: "MNQ", direction: "long" }),
  ];

  const bySymbol = computeSlices(entries, "symbol");
  const mnq = bySymbol.find((r) => r.label === "MNQ");
  assert.ok(mnq);
  assert.equal(mnq.trades, 4);
  assert.equal(mnq.wins, 2);
  assert.equal(mnq.losses, 2);

  const bySide = computeSlices(entries, "side");
  assert.equal(bySide.find((r) => r.label === "Long")?.trades, 4);
  assert.equal(bySide.find((r) => r.label === "Short")?.trades, 1);

  const wait = computePostLossWait(entries);
  assert.equal(wait.find((b) => b.bucket === "<5 min")?.trades, 1);
  assert.equal(wait.find((b) => b.bucket === "<5 min")?.netPnl, -250);
  assert.equal(wait.find((b) => b.bucket === "5–15 min")?.trades, 1);
  assert.equal(wait.find((b) => b.bucket === "5–15 min")?.netPnl, 400);

  const ordinals = computeTradeOrdinalStats(entries);
  assert.equal(ordinals.find((o) => o.ordinalLabel === "1st")?.trades, 2);
  assert.equal(ordinals.find((o) => o.ordinalLabel === "2nd")?.trades, 2);
  assert.equal(ordinals.find((o) => o.ordinalLabel === "3rd")?.trades, 1);

  const insights = computeInsights(entries);
  assert.ok(insights.length >= 1);
}

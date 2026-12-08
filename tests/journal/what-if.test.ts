import assert from "node:assert/strict";
import { whatIfReplay } from "../../src/lib/review/what-if.ts";
import type { JournalEntry } from "../../src/lib/types.ts";

function makeEntry(id: string, date: string, entryTime: string, pnl: number, rr: number): JournalEntry {
  return {
    id,
    date,
    entryTime,
    exitTime: entryTime,
    pnl,
    rr,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    notes: "",
    images: [],
    createdAt: 1,
    updatedAt: 1,
  };
}

{
  const entries = [
    makeEntry("1", "2026-10-08", "09:35", -200, -1),
    makeEntry("2", "2026-10-08", "09:37", -300, -1.5), // within 5 min of loss & pushes past -400
    makeEntry("3", "2026-10-08", "10:15", 500, 2.5),
    makeEntry("4", "2026-10-09", "09:40", 300, 1.5),
    makeEntry("5", "2026-10-09", "10:05", -100, -0.5),
  ];

  // Max 1 trade per day
  const max1 = whatIfReplay(entries, { maxTradesPerDay: 1 }, 50000);
  assert.deepEqual(max1.keptTradeIds, ["1", "4"]);
  assert.deepEqual(max1.skippedTradeIds, ["2", "3", "5"]);
  assert.equal(max1.replayedTotalUsd, 100);
  assert.equal(max1.baselineTotalUsd, 200);
  assert.equal(max1.deltaUsd, -100);

  // Min 10 min wait after loss
  const cooloff = whatIfReplay(entries, { minWaitAfterLossMinutes: 10 }, 50000);
  assert.deepEqual(cooloff.keptTradeIds, ["1", "3", "4", "5"]);
  assert.equal(cooloff.replayedTotalUsd, 500);
  assert.equal(cooloff.deltaUsd, 300);

  // Stop after 1 consecutive loss
  const stop1Loss = whatIfReplay(entries, { stopAfterConsecutiveLosses: 1 });
  assert.deepEqual(stop1Loss.keptTradeIds, ["1", "4", "5"]);

  // Enforce daily limits clamps single-trade and breaching trades cleanly
  const singleTradeDays = [
    makeEntry("a", "2026-10-10", "09:30", -180, -1.8),
    makeEntry("b", "2026-10-11", "09:30", 400, 4.0),
  ];
  const enforced = whatIfReplay(singleTradeDays, {
    maxDailyLossUsd: 100,
    dailyProfitCapUsd: 150,
    enforceDailyLimit: true,
  });
  assert.deepEqual(enforced.cappedTradeIds, ["a", "b"]);
  assert.equal(enforced.replayedTotalUsd, 50); // -100 + 150
  assert.equal(enforced.deltaUsd, -170); // 50 - 220
}

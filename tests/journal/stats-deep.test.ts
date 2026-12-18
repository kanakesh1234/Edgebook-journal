import assert from "node:assert/strict";
import {
  computeAfterStreakStats,
  computeDayAfterTradeStats,
  computeDisciplineStats,
  computeDrawdownEpisodes,
  computeFourWeekHeatmap,
  computeHalfHourStats,
  computeStrategySummaries,
  computeStreakAndHoldStats,
  filterAnalyticsEntries,
} from "../../src/lib/stats-deep.ts";
import { computeStopTargetMatrix } from "../../src/lib/review/what-if.ts";
import type { JournalEntry } from "../../src/lib/types.ts";

function e(overrides: Partial<JournalEntry>): JournalEntry {
  return {
    id: overrides.id ?? "t1",
    date: overrides.date ?? "2026-10-08",
    entryTime: overrides.entryTime ?? "09:35",
    exitTime: overrides.exitTime ?? "09:50",
    pnl: overrides.pnl ?? 100,
    rr: overrides.rr === undefined ? 1 : overrides.rr,
    instrument: overrides.instrument ?? "MNQ",
    direction: overrides.direction ?? "long",
    setup: overrides.setup ?? "ORB",
    notes: overrides.notes ?? "",
    images: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

{
  const entries: JournalEntry[] = [
    e({
      id: "1",
      date: "2026-10-05",
      entryTime: "09:35",
      exitTime: "09:45",
      pnl: 400,
      rr: 2,
      setup: "ORB",
      notes: "Clean sweep",
      reflection: { followedSetup: true, followedRisk: true, updatedAt: 1 },
      preTradeChecklist: [{ label: "Waited for level", confirmed: true }],
    }),
    e({
      id: "2",
      date: "2026-10-06",
      entryTime: "09:40",
      exitTime: "10:10",
      pnl: -300,
      rr: -1,
      instrument: "ES",
      direction: "short",
      setup: "VWAP",
      reflection: { followedSetup: false, followedRisk: true, updatedAt: 1 },
      preTradeChecklist: [{ label: "Waited for level", confirmed: false }],
    }),
    e({
      id: "3",
      date: "2026-10-06",
      entryTime: "10:15",
      exitTime: "10:35",
      pnl: -250,
      rr: -1,
      instrument: "ES",
      direction: "short",
      setup: "VWAP",
      reflection: { followedSetup: false, followedRisk: false, updatedAt: 1 },
    }),
    e({
      id: "4",
      date: "2026-10-07",
      entryTime: "09:35",
      exitTime: "09:50",
      pnl: 600,
      rr: 2.5,
      setup: "ORB",
      reflection: { followedSetup: true, followedRisk: true, updatedAt: 1 },
      preTradeChecklist: [{ label: "Waited for level", confirmed: true }],
    }),
  ];

  // Filter
  assert.equal(filterAnalyticsEntries(entries, { window: "all", symbol: "ES" }).length, 2);
  assert.equal(filterAnalyticsEntries(entries, { window: "all", side: "long" }).length, 2);
  assert.equal(filterAnalyticsEntries(entries, { window: "all", session: "NY AM" }).length, 4);

  // 4-week heatmap
  const hm = computeFourWeekHeatmap(entries, "2026-10-07");
  assert.equal(hm.weeks.length, 4);
  assert.equal(hm.activeDays, 3);
  assert.equal(hm.totalPnl, 450);

  // Half-hour buckets
  const hh = computeHalfHourStats(entries);
  assert.equal(hh[0]?.slot, "09:30");
  assert.equal(hh[0]?.trades, 3);

  // Drawdown episodes
  const dd = computeDrawdownEpisodes(entries);
  assert.equal(dd.episodes.length, 1);
  assert.equal(dd.episodes[0]?.depthUsd, -550);
  assert.equal(dd.episodes[0]?.recoveryDate, "2026-10-07");

  // Streaks & Hold
  const sh = computeStreakAndHoldStats(entries);
  assert.equal(sh.longestWinTrades, 1);
  assert.equal(sh.longestLossTrades, 2);
  assert.equal(sh.winnersMedianHoldMin, 12.5);
  assert.equal(sh.losersMedianHoldMin, 25);

  // After streak
  const after = computeAfterStreakStats(entries);
  assert.equal(after.find((r) => r.label === "After 1 loss")?.trades, 1);
  assert.equal(after.find((r) => r.label === "After 1 loss")?.avgPnl, -250);

  // Discipline & Checklist impact
  const disc = computeDisciplineStats(entries);
  assert.equal(disc.keptDays, 2);
  assert.equal(disc.brokenDays, 1);
  assert.equal(disc.keptTotalPnl, 1000);
  assert.equal(disc.brokenTotalPnl, -550);
  assert.equal(disc.checklistImpact[0]?.diffPct, 100);

  // Strategy summaries
  const strats = computeStrategySummaries(entries);
  assert.equal(strats[0]?.setup, "ORB");
  assert.equal(strats[0]?.netPnl, 1000);

  // 5x5 Stop/Target Matrix
  const matrix = computeStopTargetMatrix(entries);
  assert.equal(matrix.rows.length, 5);
  assert.equal(matrix.rows[0]?.length, 5);
  assert.ok(matrix.bestCell);
  assert.equal(matrix.bestCell.stopUsd, 300);
}

// computeDayAfterTradeStats tests
{
  // Empty input
  const empty = computeDayAfterTradeStats([], 1);
  assert.equal(empty.wonIt.days, 0);
  assert.equal(empty.lostIt.days, 0);
  assert.equal(empty.wonIt.restTotalR, null);

  // Day with 5 trades (out-of-order entryTime, duplicate timestamps, green/red/breakeven rest-of-day)
  const day1OutOfOrder: JournalEntry[] = [
    // Trade 2 (duplicate timestamp 10:00, createdAt 2) -> +150
    e({ id: "d1-t3", date: "2026-11-02", entryTime: "10:00", pnl: 150, rr: 1.5, createdAt: 2 }),
    // Trade 1 (09:30) -> -200 (Lost 1st)
    e({ id: "d1-t1", date: "2026-11-02", entryTime: "09:30", pnl: -200, rr: -1, createdAt: 1 }),
    // Trade 2 (duplicate timestamp 10:00, createdAt 1) -> +100
    e({ id: "d1-t2", date: "2026-11-02", entryTime: "10:00", pnl: 100, rr: 1, createdAt: 1 }),
    // Trade 4 (11:00) -> +50
    e({ id: "d1-t4", date: "2026-11-02", entryTime: "11:00", pnl: 50, rr: 0.5, createdAt: 3 }),
    // Trade 5 (13:00) -> -300
    e({ id: "d1-t5", date: "2026-11-02", entryTime: "13:00", pnl: -300, rr: -1.5, createdAt: 4 }),
  ];

  // Single-trade day (must be excluded for ordinal 1)
  const singleTradeDay: JournalEntry[] = [
    e({ id: "s1", date: "2026-11-03", entryTime: "09:35", pnl: 500, rr: 2 }),
  ];

  // Day with breakeven rest-of-day and missing RR in rest
  const breakevenAndMissingRDay: JournalEntry[] = [
    e({ id: "b1", date: "2026-11-04", entryTime: "09:35", pnl: 250, rr: 1 }),
    e({ id: "b2", date: "2026-11-04", entryTime: "10:05", pnl: 100, rr: null }),
    e({ id: "b3", date: "2026-11-04", entryTime: "10:35", pnl: -100, rr: -1 }),
  ];

  // Invalid date entry (must be ignored safely)
  const invalidEntry = e({ id: "inv", date: "bad-date", entryTime: "invalid", pnl: 999, rr: 5 });

  const all = Object.freeze([
    ...day1OutOfOrder,
    ...singleTradeDay,
    ...breakevenAndMissingRDay,
    invalidEntry,
  ].map((item) => Object.freeze(item)));

  // Ordinal 1: d1 (lost -200 -> rest = 100+150+50-300 = 0 breakeven, 3.0 - 1.5 = +1.5R),
  // b (won 250 -> rest = 100-100 = 0 breakeven, missing RR -> null), singleTradeDay excluded
  const ord1 = computeDayAfterTradeStats(all as JournalEntry[], 1);
  assert.equal(ord1.lostIt.days, 1);
  assert.equal(ord1.lostIt.restNetPnl, 0);
  assert.equal(ord1.lostIt.restTotalR, 1.5);
  assert.equal(ord1.lostIt.breakevenDays, 1);
  assert.equal(ord1.wonIt.days, 1);
  assert.equal(ord1.wonIt.restNetPnl, 0);
  assert.equal(ord1.wonIt.breakevenDays, 1);
  assert.equal(ord1.wonIt.restTotalR, null);

  // Ordinal 2: d1 trade 2 is d1-t2 (+100, createdAt 1), rest = +150 + 50 - 300 = -100 (red, 0.5R)
  // b trade 2 is b2 (+100), rest = -100 (red, -1R)
  const ord2 = computeDayAfterTradeStats(all as JournalEntry[], 2);
  assert.equal(ord2.wonIt.days, 2);
  assert.equal(ord2.wonIt.redDays, 2);
  assert.equal(ord2.wonIt.restNetPnl, -200);
  assert.equal(ord2.wonIt.restTotalR, -0.5);

  // Ordinal 3: d1 trade 3 is d1-t3 (+150), rest = +50 - 300 = -250 (red); b excluded (<4 trades)
  const ord3 = computeDayAfterTradeStats(all as JournalEntry[], 3);
  assert.equal(ord3.wonIt.days, 1);
  assert.equal(ord3.wonIt.restNetPnl, -250);
  assert.equal(ord3.wonIt.redDays, 1);

  // Ordinal 4: d1 trade 4 is d1-t4 (+50), rest = -300 (red)
  const ord4 = computeDayAfterTradeStats(all as JournalEntry[], 4);
  assert.equal(ord4.wonIt.days, 1);
  assert.equal(ord4.wonIt.restNetPnl, -300);
  assert.equal(ord4.wonIt.restTotalR, -1.5);
}

{
  // Strategy filtering matches by setupId, setup name via setups list, and "none"
  const stratEntries: JournalEntry[] = [
    e({ id: "st1", date: "2026-10-08", setupId: "setup-a", setup: "ORB" }),
    e({ id: "st2", date: "2026-10-09", setupId: undefined, setup: "VWAP Fade" }),
    e({ id: "st3", date: "2026-10-10", setupId: undefined, setup: "" }),
  ];
  const setups = [
    { id: "setup-a", name: "ORB" },
    { id: "setup-b", name: "VWAP Fade" },
  ];
  assert.deepEqual(
    filterAnalyticsEntries(stratEntries, { window: "all", strategy: "setup-a" }, setups).map((x) => x.id),
    ["st1"],
  );
  assert.deepEqual(
    filterAnalyticsEntries(stratEntries, { window: "all", strategy: "setup-b" }, setups).map((x) => x.id),
    ["st2"],
  );
  assert.deepEqual(
    filterAnalyticsEntries(stratEntries, { window: "all", strategy: "none" }, setups).map((x) => x.id),
    ["st3"],
  );
}

import assert from "node:assert/strict";
import {
  setupStats,
  computeRuleAdherence,
  computeReplayVsLive,
  computeMissedImpact,
  tradesForSetup,
} from "@/lib/setup-stats";
import { setupStage, type JournalEntry, type PlaybookSetup } from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { buildSetupInfos, filterSetups } from "@/components/lab/lab-model";

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: `t_${Math.random().toString(36).slice(2, 8)}`,
    date: "2026-12-03", // Thursday
    instrument: "NQ",
    direction: "long",
    setup: "Opening Range Breakout",
    pnl: 200,
    rr: 2,
    entryTime: "09:45",
    notes: "",
    images: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeSetup(overrides: Partial<PlaybookSetup> = {}): PlaybookSetup {
  return {
    id: "setup_orb",
    name: "Opening Range Breakout",
    active: true,
    version: 1,
    createdAt: 1000,
    updatedAt: 1000,
    rules: [
      { id: "r1", text: "Clean 5m break", category: "entry", required: true },
      { id: "r2", text: "Move stop to BE at 1R", category: "management", required: true },
      { id: "r3", text: "Scale at 2R", category: "exit", required: false },
    ],
    ...overrides,
  };
}

/* 1. Extended setupStats: expectancy, profitFactor, avgWin/avgLoss, maxLossStreak, adherencePct, sparkline, sweetSpots */
{
  // Dates: 2026-12-03 = Thu, 2026-12-04 = Fri, 2026-12-10 = Thu, 2026-12-11 = Fri
  const trades: JournalEntry[] = [
    makeEntry({
      id: "e1",
      date: "2026-12-03",
      entryTime: "09:40", // NY open
      instrument: "NQ",
      pnl: 400,
      rr: 2.0,
      createdAt: 1,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: true },
        { label: "Move stop to BE at 1R", confirmed: true },
      ],
    }),
    makeEntry({
      id: "e2",
      date: "2026-12-04",
      entryTime: "12:15", // Lunch
      instrument: "ES",
      pnl: -150,
      rr: -1.0,
      createdAt: 2,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: false },
        { label: "Move stop to BE at 1R", confirmed: true },
      ],
    }),
    makeEntry({
      id: "e3",
      date: "2026-12-04",
      entryTime: "12:30", // Lunch
      instrument: "ES",
      pnl: -100,
      rr: -0.5,
      createdAt: 3,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: false },
        { label: "Move stop to BE at 1R", confirmed: false },
      ],
    }),
    makeEntry({
      id: "e4",
      date: "2026-12-10",
      entryTime: "10:05", // NY open
      instrument: "NQ",
      pnl: 350,
      rr: 1.5,
      createdAt: 4,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: true },
        { label: "Move stop to BE at 1R", confirmed: true },
      ],
    }),
  ];

  const st = setupStats(trades);
  assert.equal(st.trades, 4);
  assert.equal(st.totalPnl, 500);
  assert.equal(st.winRate, 0.5);
  assert.equal(st.expectancy, 125); // 500 / 4
  assert.equal(st.expectancyR, 0.5); // (2 - 1 - 0.5 + 1.5) / 4
  assert.equal(st.avgR, 0.5);
  assert.equal(st.profitFactor, 750 / 250); // 3.0
  assert.equal(st.avgWin, 375);
  assert.equal(st.avgLoss, -125);
  assert.equal(st.maxLossStreak, 2);
  // Adherence ratios: 1.0, 0.5, 0.0, 1.0 -> avg 0.625
  assert.equal(st.adherencePct, 0.625);
  // Sparkline: [0, 400, 250, 150, 500]
  assert.deepEqual(st.sparkline, [0, 400, 250, 150, 500]);
  // Sweet spots: NY open (2 trades, +750), NQ (2 trades, +750), Thu (2 trades, +750)
  assert.equal(st.sweetSpots.bestSession, "NY open");
  assert.equal(st.sweetSpots.bestInstrument, "NQ");
  assert.equal(st.sweetSpots.bestWeekday, "Thu");
}

/* 2. Zero-loss and empty setupStats edge cases */
{
  const empty = setupStats([]);
  assert.equal(empty.trades, 0);
  assert.equal(empty.expectancy, null);
  assert.equal(empty.profitFactor, null);
  assert.equal(empty.avgWin, null);
  assert.equal(empty.avgLoss, null);
  assert.equal(empty.maxLossStreak, 0);
  assert.equal(empty.adherencePct, null);
  assert.deepEqual(empty.sparkline, []);
  assert.deepEqual(empty.sweetSpots, {
    bestSession: null,
    bestInstrument: null,
    bestWeekday: null,
  });

  const allWins = setupStats([
    makeEntry({ id: "w1", date: "2026-12-01", pnl: 300, rr: 2 }),
    makeEntry({ id: "w2", date: "2026-12-02", pnl: 200, rr: 1.5 }),
  ]);
  assert.equal(allWins.profitFactor, Infinity);
  assert.equal(allWins.avgWin, 250);
  assert.equal(allWins.avgLoss, null);
  assert.equal(allWins.maxLossStreak, 0);
  assert.deepEqual(allWins.sparkline, [0, 300, 500]);
  // Single sample per weekday -> bestWeekday must be null (< 2 samples)
  assert.equal(allWins.sweetSpots.bestWeekday, null);
  // 2 samples of NQ with +500 -> bestInstrument is NQ
  assert.equal(allWins.sweetSpots.bestInstrument, "NQ");
}

/* 3. computeRuleAdherence (followed vs skipped win rates & avg R) */
{
  const setup = makeSetup();
  const trades: JournalEntry[] = [
    makeEntry({
      pnl: 300,
      rr: 2.0,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: true },
        { label: "Move stop to BE at 1R", confirmed: true },
      ],
    }),
    makeEntry({
      pnl: 250,
      rr: 1.5,
      preTradeChecklist: [
        { label: "  clean 5m   break ", confirmed: true }, // normalized match
        { label: "Move stop to BE at 1R", confirmed: false },
      ],
    }),
    makeEntry({
      pnl: -200,
      rr: -1.0,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: false },
        { label: "Move stop to BE at 1R", confirmed: false },
      ],
    }),
    makeEntry({
      pnl: -150,
      rr: -1.0,
      preTradeChecklist: [
        { label: "Clean 5m break", confirmed: false },
      ],
    }),
  ];

  const rows = computeRuleAdherence(setup, trades);
  assert.equal(rows.length, 3);

  const r1 = rows[0];
  assert.equal(r1.ruleId, "r1");
  assert.equal(r1.followedCount, 2);
  assert.equal(r1.skippedCount, 2);
  assert.equal(r1.followedWinRate, 1); // 2/2 wins
  assert.equal(r1.skippedWinRate, 0); // 0/2 wins
  assert.equal(r1.followedAvgR, 1.75);
  assert.equal(r1.skippedAvgR, -1);

  const r2 = rows[1];
  assert.equal(r2.followedCount, 1);
  assert.equal(r2.skippedCount, 2);
  assert.equal(r2.followedWinRate, 1);
  assert.equal(r2.skippedWinRate, 0.5);

  const r3 = rows[2];
  assert.equal(r3.followedCount, 0);
  assert.equal(r3.skippedCount, 0);
  assert.equal(r3.followedWinRate, null);
  assert.equal(r3.skippedWinRate, null);
}

/* 4. computeReplayVsLive */
{
  const setup = makeSetup({ id: "s_vwap", name: "VWAP Reclaim" });
  const liveTrades = [
    makeEntry({ setupId: "s_vwap", pnl: 400 }),
    makeEntry({ setupId: "s_vwap", pnl: -100 }),
  ];

  const baseSession = {
    dateRange: { start: "2026-11-01", end: "2026-11-30" },
    sessionWindow: { startTime: "09:30", endTime: "16:00", fullDay: true },
    startingBalance: 50000,
    endingBalance: 51000,
    profitFactor: 2.0,
    maxDrawdown: 500,
    maxDailyLoss: 250,
    timeframe: "1m" as const,
    accountType: "personal" as const,
    status: "completed" as const,
  };

  const sessions: BacktestSessionSummary[] = [
    {
      ...baseSession,
      id: "bt1",
      sessionName: "VWAP NY Nov",
      strategyId: "s_vwap",
      strategyName: "VWAP Reclaim",
      instruments: ["NQ"],
      totalTrades: 10,
      netPnl: 1200,
      winRate: 0.6, // fraction
      createdAt: 1,
      lastModified: 2,
    },
    {
      ...baseSession,
      id: "bt2",
      sessionName: "VWAP Dec (name-matched)",
      strategyId: null,
      strategyName: "  vwap reclaim ",
      instruments: ["ES"],
      totalTrades: 10,
      netPnl: 800,
      winRate: 70, // defensive percentage normalization
      createdAt: 3,
      lastModified: 4,
    },
    {
      ...baseSession,
      id: "bt3",
      sessionName: "Unrelated strategy",
      strategyId: "other",
      strategyName: "Mean Reversion",
      instruments: ["NQ"],
      totalTrades: 20,
      netPnl: 9999,
      winRate: 0.9,
      createdAt: 5,
      lastModified: 6,
    },
  ];

  const cmp = computeReplayVsLive(setup, liveTrades, sessions);
  assert.equal(cmp.replayCount, 2);
  assert.equal(cmp.replayTrades, 20);
  assert.equal(cmp.replayNetPnl, 2000);
  assert.ok(cmp.replayWinRate !== null && Math.abs(cmp.replayWinRate - 0.65) < 1e-9);
  assert.equal(cmp.liveTrades, 2);
  assert.equal(cmp.liveWinRate, 0.5);
  assert.equal(cmp.liveNetPnl, 300);
}

/* 5. computeMissedImpact */
{
  const empty = computeMissedImpact({ missedTrades: undefined });
  assert.deepEqual(empty, { count: 0, totalPotentialR: 0, totalPotentialPnl: 0 });

  const withMissed = computeMissedImpact({
    missedTrades: [
      { id: "m1", date: "2026-12-01", instrument: "NQ", potentialR: 2.5, potentialPnl: 625, reason: "Hesitated", createdAt: 1 },
      { id: "m2", date: "2026-12-03", instrument: "ES", potentialR: 1.75, potentialPnl: 350, createdAt: 2 },
    ],
  });
  assert.equal(withMissed.count, 2);
  assert.equal(withMissed.totalPotentialR, 4.25);
  assert.equal(withMissed.totalPotentialPnl, 975);
}

/* 6. Stage compatibility + filterSetups stage filtering & sorting */
{
  assert.equal(setupStage({ active: true }), "live");
  assert.equal(setupStage({ active: false }), "archived");
  assert.equal(setupStage({ active: true, stage: "testing" }), "testing");
  assert.equal(setupStage({ active: false, stage: "live" }), "live");

  const sLiveA = makeSetup({ id: "s1", name: "Beta ORB", stage: "live", active: true });
  const sLiveB = makeSetup({ id: "s2", name: "Alpha VWAP", stage: "live", active: true });
  const sTest = makeSetup({ id: "s3", name: "Gamma Sweep", stage: "testing", active: true });
  const sArch = makeSetup({ id: "s4", name: "Old Breakout", active: false }); // legacy archived

  const entries: JournalEntry[] = [
    // s1: 3 trades, 100% win, +900
    makeEntry({ setupId: "s1", date: "2026-12-01", pnl: 300 }),
    makeEntry({ setupId: "s1", date: "2026-12-02", pnl: 300 }),
    makeEntry({ setupId: "s1", date: "2026-12-03", pnl: 300 }),
    // s2: 5 trades, 60% win, +400 (higher trade count)
    makeEntry({ setupId: "s2", date: "2026-12-01", pnl: 300 }),
    makeEntry({ setupId: "s2", date: "2026-12-02", pnl: 300 }),
    makeEntry({ setupId: "s2", date: "2026-12-03", pnl: 200 }),
    makeEntry({ setupId: "s2", date: "2026-12-04", pnl: -200 }),
    makeEntry({ setupId: "s2", date: "2026-12-05", pnl: -200 }),
    // s3: 1 trade, -100
    makeEntry({ setupId: "s3", date: "2026-12-01", pnl: -100 }),
  ];

  assert.equal(tradesForSetup(sLiveA, entries).length, 3);
  const infos = buildSetupInfos([sLiveA, sLiveB, sTest, sArch], entries);

  // Stage filtering
  assert.deepEqual(
    filterSetups(infos, "", "playbook", "live").map((i) => i.setup.id),
    ["s1", "s2"],
  );
  assert.deepEqual(
    filterSetups(infos, "", "playbook", "testing").map((i) => i.setup.id),
    ["s3"],
  );
  assert.deepEqual(
    filterSetups(infos, "", "playbook", "archived").map((i) => i.setup.id),
    ["s4"],
  );
  assert.equal(filterSetups(infos, "", "playbook", "all").length, 4);

  // Sorting across all
  assert.deepEqual(
    filterSetups(infos, "", "pnl", "all").map((i) => i.setup.id),
    ["s1", "s2", "s4", "s3"],
  );
  assert.deepEqual(
    filterSetups(infos, "", "winrate", "all").map((i) => i.setup.id),
    ["s1", "s2", "s3", "s4"],
  );
  assert.deepEqual(
    filterSetups(infos, "", "trades", "all").map((i) => i.setup.id),
    ["s2", "s1", "s3", "s4"],
  );
  assert.deepEqual(
    filterSetups(infos, "", "name", "all").map((i) => i.setup.id),
    ["s2", "s1", "s3", "s4"],
  );
  const byEdge = filterSetups(infos, "", "edge", "all");
  // Reliable setup (s2, 5 trades) ranks ahead of low-sample setups (s1, 3 trades), then by score
  assert.equal(byEdge[0].setup.id, "s2");
  assert.equal(byEdge[1].setup.id, "s1");

  // Query search
  assert.deepEqual(
    filterSetups(infos, "vwap", "playbook", "all").map((i) => i.setup.id),
    ["s2"],
  );
}

console.log("playbook-pro.test.ts ok");

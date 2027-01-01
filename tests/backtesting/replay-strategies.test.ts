import assert from "node:assert/strict";
import {
  STRATEGY_DOT_COLORS,
  formatAutoReplayName,
  nextStrategyColor,
  resolveReplayStrategy,
  strategyColor,
} from "../../src/lib/strategies.ts";
import { filterSessions } from "../../src/components/lab/lab-model.ts";
import type { BacktestSessionSummary } from "../../src/lib/backtesting/types.ts";
import type { PlaybookSetup } from "../../src/lib/types.ts";

function makeSetup(overrides: Partial<PlaybookSetup> = {}): PlaybookSetup {
  return {
    id: overrides.id ?? "s1",
    name: overrides.name ?? "ORB",
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeSummary(overrides: Partial<BacktestSessionSummary> = {}): BacktestSessionSummary {
  return {
    id: overrides.id ?? "b1",
    sessionName: overrides.sessionName ?? "NQ · Dec 10 – Dec 14",
    strategyId: overrides.strategyId ?? null,
    strategyName: overrides.strategyName ?? null,
    instruments: overrides.instruments ?? ["NQ"],
    dateRange: overrides.dateRange ?? { start: "2026-12-10T14:30:00Z", end: "2026-12-14T21:00:00Z" },
    sessionWindow: { startTime: "09:30", endTime: "16:00" },
    startingBalance: 50000,
    endingBalance: 51000,
    netPnl: 1000,
    winRate: 60,
    totalTrades: 5,
    profitFactor: 2.0,
    maxDrawdown: 300,
    maxDailyLoss: 200,
    accountType: "personal",
    status: "completed",
    timeframe: "1m",
    lastModified: 1000,
    createdAt: 1000,
    ...overrides,
  };
}

// 1) Auto-naming format
const currentYear = new Date().getUTCFullYear();
const prevYear = currentYear - 1;
assert.equal(formatAutoReplayName(["NQ"], `${currentYear}-12-10`, `${currentYear}-12-14`), "NQ · Dec 10 – Dec 14");
assert.equal(formatAutoReplayName(["MNQ", "ES"], `${currentYear}-12-10`, `${currentYear}-12-14`), "MNQ, ES · Dec 10 – Dec 14");
assert.equal(formatAutoReplayName(["NQ", "ES", "GC"], `${currentYear}-12-10`, `${currentYear}-12-14`), "NQ +2 · Dec 10 – Dec 14");
assert.equal(formatAutoReplayName(["NQ"], `${prevYear}-12-28`, `${currentYear}-01-03`), `NQ · Dec 28, ${prevYear} – Jan 3, ${currentYear}`);
assert.equal(formatAutoReplayName(["NQ"], `${prevYear}-12-10`, `${prevYear}-12-14`), `NQ · Dec 10, ${prevYear} – Dec 14, ${prevYear}`);

// 2) Strategy colors & resolution
const setups: PlaybookSetup[] = [
  makeSetup({ id: "s1", name: "NY Open", color: "#5aa9ff" }),
  makeSetup({ id: "s2", name: "London Sweep" }),
];
assert.equal(strategyColor(setups[0]), "#5aa9ff");
assert.ok((STRATEGY_DOT_COLORS as readonly string[]).includes(strategyColor(setups[1])));
assert.notEqual(nextStrategyColor([makeSetup({ id: "s1", color: STRATEGY_DOT_COLORS[0] })]), STRATEGY_DOT_COLORS[0]);

const resolvedLive = resolveReplayStrategy("s1", "Old Name", setups);
assert.deepEqual(resolvedLive, { id: "s1", name: "NY Open", color: "#5aa9ff" });

const resolvedSnapshot = resolveReplayStrategy("deleted-id", "Archived Strat", setups);
assert.equal(resolvedSnapshot?.name, "Archived Strat");
assert.equal(resolveReplayStrategy(null, null, setups), null);

// 3) Replay history filtering by strategy + query
const list: BacktestSessionSummary[] = [
  makeSummary({ id: "1", sessionName: "Morning Run", strategyId: "s1", strategyName: "NY Open" }),
  makeSummary({ id: "2", sessionName: "Afternoon Run", strategyId: "s2", strategyName: "London Sweep" }),
  makeSummary({ id: "3", sessionName: "Untagged Run", strategyId: null, strategyName: null }),
];

assert.equal(filterSessions(list, "", "recent", "all").length, 3);
assert.deepEqual(filterSessions(list, "", "recent", "all", "s1").map((s) => s.id), ["1"]);
assert.deepEqual(filterSessions(list, "", "recent", "all", "none").map((s) => s.id), ["3"]);
assert.deepEqual(filterSessions(list, "london", "recent", "all").map((s) => s.id), ["2"]);

console.log("replay-strategies tests passed");
